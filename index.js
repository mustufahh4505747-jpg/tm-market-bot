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

function isStaffOrOwner(member, ownerId) {
  if (!member) return false;
  if (member.id === ownerId) return true;
  if (member.permissions?.has(PermissionsBitField.Flags.Administrator)) return true;
  if (process.env.SELLER_ROLE_ID && member.roles?.cache?.has(process.env.SELLER_ROLE_ID)) {
    return true;
  }
  return false;
}

function isStaffOnly(member) {
  if (!member) return false;
  if (member.permissions?.has(PermissionsBitField.Flags.Administrator)) return true;
  if (process.env.SELLER_ROLE_ID && member.roles?.cache?.has(process.env.SELLER_ROLE_ID)) {
    return true;
  }
  return false;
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

      const cat = CATEGORY_MAP[chosen] || { slug: 'طلب', title: 'طلب' };
      const userPart = cleanChannelName(interaction.user.username);
      const channelName = cleanChannelName(`${cat.slug}-${userPart}`);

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
        topic: `owner:${interaction.user.id}|category:${chosen}|claimed:none`,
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

      const topic = channel.topic || '';
      const ownerMatch = topic.match(/owner:(\d+)/);
      const catMatch = topic.match(/category:([a-z_]+)/);
      const claimedMatch = topic.match(/claimed:(\d+|none)/);

      const ownerId = ownerMatch ? ownerMatch[1] : null;
      const categoryKey = catMatch ? catMatch[1] : 'support';
      const categoryTitle = (CATEGORY_MAP[categoryKey] || { title: 'طلب' }).title;
      let claimedById = claimedMatch && claimedMatch[1] !== 'none' ? claimedMatch[1] : null;

      if (interaction.customId === 'tm_ticket_claim') {
        if (!isStaffOnly(interaction.member)) {
          await interaction.reply({
            content: 'هذا الزر مخصص للإدارة / Seller فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }
        claimedById = interaction.user.id;
        await channel.setTopic(`owner:${ownerId || '0'}|category:${categoryKey}|claimed:${claimedById}`);
        await interaction.message.edit({
          embeds: [buildTicketEmbed(ownerId || interaction.user.id, categoryTitle, claimedById)],
          components: buildControlRows(claimedById)
        });
        await interaction.reply({ content: 'تم استلام التذكرة.', flags: MessageFlags.Ephemeral });
        return;
      }

      if (interaction.customId === 'tm_ticket_unclaim') {
        if (!isStaffOnly(interaction.member)) {
          await interaction.reply({
            content: 'هذا الزر مخصص للإدارة / Seller فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }
        claimedById = null;
        await channel.setTopic(`owner:${ownerId || '0'}|category:${categoryKey}|claimed:none`);
        await interaction.message.edit({
          embeds: [buildTicketEmbed(ownerId || interaction.user.id, categoryTitle, null)],
          components: buildControlRows(null)
        });
        await interaction.reply({ content: 'تم إلغاء الاستلام.', flags: MessageFlags.Ephemeral });
        return;
      }

      if (interaction.customId === 'tm_ticket_rename') {
        if (!isStaffOrOwner(interaction.member, ownerId)) {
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
        if (!isStaffOrOwner(interaction.member, ownerId)) {
          await interaction.reply({
            content: 'لا تملك صلاحية إغلاق هذه التذكرة.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }
        await interaction.reply({ content: 'سيتم إغلاق التذكرة خلال 3 ثوانٍ...' });
        setTimeout(() => channel.delete().catch(() => {}), 3000);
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
