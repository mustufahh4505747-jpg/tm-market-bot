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
  AttachmentBuilder,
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
    try {
      const command = require(path.join(commandsPath, file));
      if (command?.data?.name && typeof command.execute === 'function') {
        client.commands.set(command.data.name, command);
      }
    } catch (err) {
      console.error(`Failed loading command ${file}:`, err);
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

const transcriptCache = new Map();

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
}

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
  if (!interaction.guild) return null;
  if (interaction.member && interaction.member.roles?.cache) {
    return interaction.member;
  }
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

function buildHtmlTranscript(channel, messages, meta) {
  const sorted = [...messages.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const rows = sorted.map(msg => {
    const time = new Date(msg.createdTimestamp).toLocaleString('ar-IQ');
    const author = escapeHtml(msg.author?.tag || 'Unknown');
    const content = escapeHtml(msg.content || '[مرفق / Embed]');
    const attachments = msg.attachments?.size
      ? `<div class="att">${[...msg.attachments.values()]
          .map(a => `<a href="${escapeHtml(a.url)}">${escapeHtml(a.name)}</a>`)
          .join(' | ')}</div>`
      : '';

    return `
      <div class="msg">
        <div class="meta"><strong>${author}</strong> <span>${escapeHtml(time)}</span></div>
        <div class="body">${content}</div>
        ${attachments}
      </div>
    `;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8" />
<title>Ticket Log - ${escapeHtml(channel.name)}</title>
<style>
  body { font-family: Tahoma, Arial, sans-serif; background: #1e1f22; color: #f2f3f5; margin: 0; padding: 24px; }
  .header { background: #2b2d31; padding: 16px; border-radius: 10px; margin-bottom: 18px; border: 1px solid #3f4147; }
  .msg { background: #2b2d31; padding: 12px 14px; border-radius: 8px; margin-bottom: 10px; border-right: 3px solid #5865f2; }
  .meta { font-size: 12px; color: #b5bac1; margin-bottom: 6px; display: flex; justify-content: space-between; }
  .body { white-space: pre-wrap; word-break: break-word; font-size: 14px; }
  .att { margin-top: 6px; font-size: 12px; }
  .att a { color: #00a8fc; }
</style>
</head>
<body>
  <div class="header">
    <h2>Ticket Log: #${escapeHtml(channel.name)}</h2>
    <div>القسم: ${escapeHtml(meta.categoryTitle)} | السبب: ${escapeHtml(meta.reason)}</div>
  </div>
  ${rows || '<div class="msg">لا توجد رسائل مسجلة.</div>'}
</body>
</html>`;
}

async function findExistingOrderTicket(guild, userId) {
  if (!guild) return null;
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

async function sendTicketLog(guild, channel, messages, payload) {
  if (!TICKET_LOG_CHANNEL_ID || !guild) return;
  try {
    const logChannel =
      guild.channels.cache.get(TICKET_LOG_CHANNEL_ID) ||
      (await guild.channels.fetch(TICKET_LOG_CHANNEL_ID).catch(() => null));

    if (!logChannel || logChannel.type !== ChannelType.GuildText) return;

    const transcriptId = `${channel.id}-${Date.now()}`;
    const sorted = [...messages.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
    const previewLines = sorted.slice(-25).map(m => {
      const time = new Date(m.createdTimestamp).toLocaleTimeString('ar-IQ', {
        hour: '2-digit',
        minute: '2-digit'
      });
      return `[${time}] ${m.author?.username || 'User'}: ${m.content || '[مرفق/Embed]'}`;
    });

    transcriptCache.set(transcriptId, {
      channelName: channel.name,
      categoryTitle: payload.categoryTitle,
      reason: payload.reason,
      lines: previewLines
    });
    setTimeout(() => transcriptCache.delete(transcriptId), 1000 * 60 * 60 * 24);

    const html = buildHtmlTranscript(channel, messages, payload);
    const file = new AttachmentBuilder(Buffer.from(html, 'utf8'), {
      name: `ticket-log-${cleanChannelName(channel.name)}.html`
    });

    const embed = new EmbedBuilder()
      .setColor(0xED4245)
      .setTitle('📁 Ticket Log — سجل إغلاق تذكرة')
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
      .setFooter({ text: `TM MARKET • Ticket Log • ${messages.size} رسالة` })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`tm_view_log_${transcriptId}`)
        .setLabel('View Ticket Log')
        .setStyle(ButtonStyle.Primary)
    );

    await logChannel.send({
      embeds: [embed],
      files: [file],
      components: [row]
    });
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
      if (interaction.customId.startsWith('tm_view_log_')) {
        const transcriptId = interaction.customId.replace('tm_view_log_', '');
        const data = transcriptCache.get(transcriptId);

        if (!data) {
          await interaction.reply({
            content: 'انتهت صلاحية العرض السريع؛ افتح ملف HTML المرفق في نفس الرسالة.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const text = data.lines.join('\n').slice(0, 3800) || 'لا توجد رسائل.';
        const previewEmbed = new EmbedBuilder()
          .setColor(0x5865F2)
          .setTitle(`Ticket Log — #${data.channelName}`)
          .setDescription(
            `**القسم:** ${data.categoryTitle}\n**السبب:** ${data.reason}\n\n\`\`\`text\n${text}\n\`\`\``
          );

        await interaction.reply({
          embeds: [previewEmbed],
          flags: MessageFlags.Ephemeral
        });
        return;
      }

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
        await channel
          .setTopic(`owner:${ownerId || '0'}|category:${categoryKey}|claimed:${claimedById}|opened:${openedAtUnix}`)
          .catch(() => {});
        await interaction.message
          .edit({
            embeds: [buildTicketEmbed(ownerId || interaction.user.id, categoryTitle, claimedById)],
            components: buildControlRows(claimedById)
          })
          .catch(() => {});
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
        await channel
          .setTopic(`owner:${ownerId || '0'}|category:${categoryKey}|claimed:none|opened:${openedAtUnix}`)
          .catch(() => {});
        await interaction.message
          .edit({
            embeds: [buildTicketEmbed(ownerId || interaction.user.id, categoryTitle, null)],
            components: buildControlRows(null)
          })
          .catch(() => {});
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

      const messages = await channel.messages.fetch({ limit: 100 }).catch(() => new Collection());

      await interaction.reply({
        content: `تم تأكيد الإغلاق (**السبب:** ${reason}). جاري حفظ اللوق وحذف التذكرة...`
      });

      await sendTicketLog(interaction.guild, channel, messages, {
        ownerId: parsed.ownerId,
        closedById: interaction.user.id,
        reason,
        openedAtUnix: parsed.openedAtUnix,
        categoryTitle
      });

      await channel.delete().catch(() => {});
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
