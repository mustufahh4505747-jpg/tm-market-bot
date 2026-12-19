const {
  Client,
  GatewayIntentBits,
  Collection,
  ChannelType,
  PermissionsBitField,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
  Events
} = require('discord.js');
const fs = require('fs');
const path = require('path');

const TICKET_LOG_CHANNEL_ID =
  process.env.TICKET_LOG_CHANNEL_ID || '1583899305641508945';

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

client.commands = new Collection();
const commandsPath = path.join(__dirname, 'commands');
if (fs.existsSync(commandsPath)) {
  for (const file of fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'))) {
    const command = require(path.join(commandsPath, file));
    if (command?.data?.name) {
      client.commands.set(command.data.name, command);
    }
  }
}

const CATEGORY_MAP = {
  discord_products: { slug: 'منتجات-دسكورد', title: 'منتجات دسكورد' },
  nitro: { slug: 'نيترو', title: 'نيترو' },
  subscriptions: { slug: 'اشتراك', title: 'اشتراك' },
  exchange: { slug: 'صرف', title: 'صرف' },
  support: { slug: 'دعم-فني', title: 'دعم فني' }
};

function cleanChannelName(input) {
  const cleaned = String(input || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\p{L}\p{N}-]/gu, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');

  return cleaned.slice(0, 95) || 'تذكرة';
}

async function resolveGuildMember(interaction) {
  if (interaction.member && interaction.member.roles?.cache) {
    return interaction.member;
  }
  if (!interaction.guild) return null;
  return interaction.guild.members.fetch(interaction.user.id).catch(() => null);
}

function isStaffOnly(member) {
  if (!member) return false;
  if (member.permissions?.has(PermissionsBitField.Flags.Administrator)) return true;
  if (process.env.SELLER_ROLE_ID && member.roles?.cache?.has(process.env.SELLER_ROLE_ID)) {
    return true;
  }
  return false;
}

function isStaffOrOwner(member, ownerId) {
  if (!member) return false;
  if (member.id === ownerId) return true;
  return isStaffOnly(member);
}

function parseTicketTopic(topic) {
  const text = topic || '';
  const ownerMatch = text.match(/owner:(\d+)/);
  const catMatch = text.match(/category:([a-z_]+)/);
  const claimedMatch = text.match(/claimed:(\d+|none)/);
  const openedMatch = text.match(/opened:(\d+)/);

  return {
    ownerId: ownerMatch ? ownerMatch[1] : null,
    categoryKey: catMatch ? catMatch[1] : 'support',
    claimedById: claimedMatch && claimedMatch[1] !== 'none' ? claimedMatch[1] : null,
    openedAtUnix: openedMatch ? Number(openedMatch[1]) : Math.floor(Date.now() / 1000)
  };
}

function buildTicketEmbed(userId, categoryTitle, claimedById = null) {
  const statusText = claimedById
    ? `تم الاستلام بواسطة <@${claimedById}>.`
    : 'بانتظار الاستلام.';

  return new EmbedBuilder()
    .setColor(0x2B2D31)
    .setTitle(`🎫 ${categoryTitle} — تذكرة جديدة`)
    .setDescription(
      `أهلاً بك <@${userId}> في **TM MARKET**!\n\n` +
      `• **الحالة:** ${statusText}\n` +
      `• يرجى كتابة تفاصيل طلبك أو استفسارك بوضوح.\n` +
      `• أزرار التحكم بالأسفل مخصصة للإدارة / Seller.`
    )
    .setFooter({ text: 'TM MARKET • Tickets' })
    .setTimestamp();
}

function buildControlRows(claimedById = null) {
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('tm_ticket_claim')
      .setLabel('استلام التذكرة')
      .setStyle(ButtonStyle.Success)
      .setDisabled(Boolean(claimedById)),
    new ButtonBuilder()
      .setCustomId('tm_ticket_unclaim')
      .setLabel('إلغاء الاستلام')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!claimedById),
    new ButtonBuilder()
      .setCustomId('tm_ticket_rename')
      .setLabel('تغيير الاسم')
      .setStyle(ButtonStyle.Primary)
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('tm_ticket_close')
      .setLabel('إغلاق التذكرة')
      .setStyle(ButtonStyle.Danger)
  );

  return [row1, row2];
}

async function findExistingOrderTicket(guild, userId) {
  const cached = guild.channels.cache.filter(ch => ch && ch.type === ChannelType.GuildText);
  const pool = cached.size > 0 ? cached : await guild.channels.fetch().catch(() => new Collection());

  for (const [, ch] of pool) {
    if (!ch || ch.type !== ChannelType.GuildText) continue;
    const parsed = parseTicketTopic(ch.topic);
    if (parsed.ownerId === userId && parsed.categoryKey !== 'support') {
      return ch;
    }
  }
  return null;
}

async function sendTicketLog(guild, payload) {
  if (!TICKET_LOG_CHANNEL_ID) return;
  try {
    const logChannel =
      guild.channels.cache.get(TICKET_LOG_CHANNEL_ID) ||
      (await guild.channels.fetch(TICKET_LOG_CHANNEL_ID).catch(() => null));

    if (!logChannel || logChannel.type !== ChannelType.GuildText) return;

    const embed = new EmbedBuilder()
      .setColor(0xED4245)
      .setTitle('📁 سجل إغلاق تذكرة')
      .addFields(
        { name: 'اسم التذكرة', value: `\`${payload.channelName}\``, inline: true },
        { name: 'القسم', value: payload.categoryTitle, inline: true },
        { name: 'صاحب التذكرة', value: payload.ownerId ? `<@${payload.ownerId}>` : 'غير معروف', inline: true },
        { name: 'أغلقها', value: `<@${payload.closedById}>`, inline: true },
        { name: 'السبب', value: payload.reason || 'لم يُذكر سبب', inline: false },
        {
          name: 'الوقت',
          value: `فُتحت: <t:${payload.openedAtUnix}:R>\nأُغلقت: <t:${Math.floor(Date.now() / 1000)}:f>`,
          inline: false
        }
      )
      .setFooter({ text: `TM MARKET • Ticket Log • ${payload.messagesCount} رسالة أخيرة` })
      .setTimestamp();

    await logChannel.send({ embeds: [embed] });
  } catch (err) {
    console.error('Ticket log error:', err);
  }
}

client.once(Events.ClientReady, async () => {
  console.log(`Logged in as ${client.user.tag}`);

  if (process.env.GUILD_ID && client.application) {
    try {
      const body = client.commands.map(cmd => cmd.data.toJSON());
      await client.application.commands.set(body, process.env.GUILD_ID);
      console.log(`Synced ${body.length} guild commands.`);
    } catch (err) {
      console.error('Command sync error:', err);
    }
  }
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;
      await command.execute(interaction);
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'tm_ticket_select') {
      const chosen = interaction.values[0];

      if (chosen === 'reset_menu') {
        await interaction.reply({
          content: 'تمت إعادة ضبط القائمة.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (chosen !== 'support') {
        const existingTicket = await findExistingOrderTicket(interaction.guild, interaction.user.id);
        if (existingTicket) {
          await interaction.reply({
            content: `لديك تذكرة طلب مفتوحة بالفعل: ${existingTicket}. أغلقها أولاً قبل فتح تذكرة جديدة.`,
            flags: MessageFlags.Ephemeral
          });
          return;
        }
      }

      const cat = CATEGORY_MAP[chosen] || { slug: 'طلب', title: 'طلب' };
      const userPart = cleanChannelName(interaction.user.username);
      const channelName = cleanChannelName(`${cat.slug}-${userPart}`);
      const openedAtUnix = Math.floor(Date.now() / 1000);

      const overwrites = [
        {
          id: interaction.guild.roles.everyone.id,
          deny: [PermissionsBitField.Flags.ViewChannel]
        },
        {
          id: interaction.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory
          ]
        },
        {
          id: client.user.id,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ManageChannels
          ]
        }
      ];

      if (process.env.SELLER_ROLE_ID) {
        overwrites.push({
          id: process.env.SELLER_ROLE_ID,
          allow: [
            PermissionsBitField.Flags.ViewChannel,
            PermissionsBitField.Flags.SendMessages,
            PermissionsBitField.Flags.ReadMessageHistory
          ]
        });
      }

      const ticketChannel = await interaction.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        parent: process.env.TICKET_CATEGORY_ID || null,
        topic: `owner:${interaction.user.id}|category:${chosen}|claimed:none|opened:${openedAtUnix}`,
        permissionOverwrites: overwrites
      });

      const embed = buildTicketEmbed(interaction.user.id, cat.title, null);
      await ticketChannel.send({
        content: `<@${interaction.user.id}>${process.env.SELLER_ROLE_ID ? ` <@&${process.env.SELLER_ROLE_ID}>` : ''}`,
        embeds: [embed],
        components: buildControlRows(null)
      });

      await interaction.reply({
        content: `تم فتح تذكرتك: ${ticketChannel}`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (interaction.isButton()) {
      const channel = interaction.channel;
      if (!channel || channel.type !== ChannelType.GuildText) return;

      const member = await resolveGuildMember(interaction);
      const parsed = parseTicketTopic(channel.topic);
      const { ownerId, categoryKey, openedAtUnix } = parsed;
      const categoryTitle = (CATEGORY_MAP[categoryKey] || { title: 'طلب' }).title;
      let claimedById = parsed.claimedById;

      if (interaction.customId === 'tm_ticket_claim') {
        if (!isStaffOnly(member)) {
          await interaction.reply({
            content: 'هذا الزر مخصص للإدارة / Seller فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }
        claimedById = interaction.user.id;
        await channel.setTopic(
          `owner:${ownerId || '0'}|category:${categoryKey}|claimed:${claimedById}|opened:${openedAtUnix}`
        );
        await interaction.message.edit({
          embeds: [buildTicketEmbed(ownerId || interaction.user.id, categoryTitle, claimedById)],
          components: buildControlRows(claimedById)
        });
        await interaction.reply({ content: 'تم استلام التذكرة.', flags: MessageFlags.Ephemeral });
        return;
      }

      if (interaction.customId === 'tm_ticket_unclaim') {
        if (!isStaffOnly(member)) {
          await interaction.reply({
            content: 'هذا الزر مخصص للإدارة / Seller فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }
        claimedById = null;
        await channel.setTopic(
          `owner:${ownerId || '0'}|category:${categoryKey}|claimed:none|opened:${openedAtUnix}`
        );
        await interaction.message.edit({
          embeds: [buildTicketEmbed(ownerId || interaction.user.id, categoryTitle, null)],
          components: buildControlRows(null)
        });
        await interaction.reply({ content: 'تم إلغاء الاستلام.', flags: MessageFlags.Ephemeral });
        return;
      }

      if (interaction.customId === 'tm_ticket_rename') {
        if (!isStaffOrOwner(member, ownerId)) {
          await interaction.reply({
            content: 'لا تملك صلاحية تغيير اسم هذه التذكرة.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const modal = new ModalBuilder()
          .setCustomId('tm_rename_modal')
          .setTitle('تغيير اسم التذكرة');

        const input = new TextInputBuilder()
          .setCustomId('tm_new_name')
          .setLabel('الاسم الجديد (عربي / إنجليزي / أرقام / -)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(90);

        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await interaction.showModal(modal);
        return;
      }

      if (interaction.customId === 'tm_ticket_close') {
        if (!isStaffOnly(member)) {
          await interaction.reply({
            content: 'لا يمكنك إغلاق التذكرة؛ الإغلاق مخصص للإدارة / Seller فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const modal = new ModalBuilder()
          .setCustomId('tm_close_modal')
          .setTitle('إغلاق التذكرة');

        const reasonInput = new TextInputBuilder()
          .setCustomId('tm_close_reason')
          .setLabel('سبب الإغلاق (اختياري - اضغط Enter للإغلاق)')
          .setPlaceholder('اكتب السبب أو اتركه فارغاً...')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setMaxLength(200);

        modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
        await interaction.showModal(modal);
      }
    }

    if (interaction.isModalSubmit() && interaction.customId === 'tm_rename_modal') {
      const rawName = interaction.fields.getTextInputValue('tm_new_name');
      const finalName = cleanChannelName(rawName);

      await interaction.channel.setName(finalName);
      await interaction.reply({
        content: `تم تغيير اسم التذكرة إلى: **${finalName}**`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === 'tm_close_modal') {
      const channel = interaction.channel;
      if (!channel || channel.type !== ChannelType.GuildText) return;

      const member = await resolveGuildMember(interaction);
      if (!isStaffOnly(member)) {
        await interaction.reply({
          content: 'لا يمكنك إغلاق التذكرة؛ الإغلاق مخصص للإدارة / Seller فقط.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const reason = interaction.fields.getTextInputValue('tm_close_reason')?.trim() || 'لم يُذكر سبب';
      const parsed = parseTicketTopic(channel.topic);
      const categoryTitle = (CATEGORY_MAP[parsed.categoryKey] || { title: 'طلب' }).title;

      let messagesCount = 0;
      try {
        const fetched = await channel.messages.fetch({ limit: 50 });
        messagesCount = fetched.size;
      } catch (_) {}

      await interaction.reply({
        content: `تم تأكيد الإغلاق (**السبب:** ${reason}). سيتم حذف التذكرة خلال 3 ثوانٍ...`
      });

      await sendTicketLog(interaction.guild, {
        channelName: channel.name,
        categoryTitle,
        ownerId: parsed.ownerId,
        closedById: interaction.user.id,
        reason,
        openedAtUnix: parsed.openedAtUnix,
        messagesCount
      });

      setTimeout(() => {
        channel.delete().catch(() => {});
      }, 3000);
    }
  } catch (err) {
    console.error('Interaction error:', err);
    const code = err?.code ?? err?.rawError?.code;
    const status = err?.status ?? err?.rawError?.status;

    const msg =
      status === 429
        ? 'تعذر تغيير الاسم بسبب حد التعديل السريع من ديسكورد (مرتين كل 10 دقائق).'
        : code === 50035
          ? 'الاسم غير صالح أو لا يمكن تطبيقه على هذا النوع من الرومات.'
          : 'حدث خطأ أثناء تنفيذ العملية.';

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
    } else {
      await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
