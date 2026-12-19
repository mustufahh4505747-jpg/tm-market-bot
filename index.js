const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const {
  Client,
  Collection,
  GatewayIntentBits,
  REST,
  Routes,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
  PermissionsBitField,
  AttachmentBuilder,
  MessageFlags
} = require('discord.js');

const LOG_CHANNEL_ID = process.env.TICKET_LOG_CHANNEL_ID || '1583943883728101438';
const REQUIRED_STAFF_ROLE_ID = '1583693451700998164';
const LOGS_DIR = path.join(__dirname, 'ticket_logs');

const SECTIONS = {
  discord_products: {
    label: 'منتجات الدسكورد',
    prefix: 'منتجات-دسكورد',
    isOrder: true,
    intro: 'مرحباً بك في قسم منتجات الدسكورد، يسعدنا توفير حسابات وخدمات الدسكورد بأعلى سرعة وضمان.',
    fields: [
      '• نوع المنتج المطلوب: (نيترو / بوستات / حسابات / خدمات أخرى)',
      '• المدة أو الكمية: (شهر / سنة / عدد البوستات)',
      '• ملاحظات إضافية: (اختياري)',
      '• وسيلة الدفع المناسبة لك:'
    ]
  },
  subscriptions: {
    label: 'الاشتراكات',
    prefix: 'اشتراك',
    isOrder: true,
    intro: 'مرحباً بك في قسم الاشتراكات الرقمية، نشكر ثقتك بمتجرنا ويسعدنا تفعيل اشتراكك بسرعة وضمان.',
    fields: [
      '• نوع الاشتراك المطلوب: (Netflix / Spotify / YouTube / شاهد / أخرى)',
      '• مدة الاشتراك: (شهر / 3 أشهر / سنة)',
      '• نوع التفعيل: (حساب خاص / تفعيل على حسابك الشخصي)',
      '• وسيلة الدفع المناسبة لك:'
    ]
  },
  exchange: {
    label: 'للصرف',
    prefix: 'صرف',
    isOrder: true,
    intro: 'مرحباً بك في قسم الصرف والتحويل، نوفر خدمة صرف العملات والرصيد الرقمي بأسرع وقت وأمان.',
    fields: [
      '• المبلغ والعملة الحالية:',
      '• العملة المطلوب التحويل إليها:',
      '• تفاصيل المحفظة أو الحساب:',
      '• وسيلة الدفع المناسبة لك:'
    ]
  },
  support: {
    label: 'الدعم الفني و الاستفسار',
    prefix: 'دعم',
    isOrder: false,
    intro: 'مرحباً بك في قسم الدعم الفني والاستفسار، اكتب سؤالك أو مشكلتك بوضوح وسيقوم فريقنا بمساعدتك.',
    fields: [
      '• نوع الطلب: (استفسار عام / متابعة طلب / شكوى)',
      '• رقم التذكرة أو الطلب (إن وجد):',
      '• شرح مختصر للموضوع:'
    ]
  }
};

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

client.commands = new Collection();
const transcripts = new Map();
const liveTickets = new Map(); // channelId -> { events: [], edited: Map, deleted: [] }
const openTickets = new Map();
const claimedTickets = new Map();
const lockedTickets = new Set();

function ensureTicketState(channelId) {
  if (!liveTickets.has(channelId)) {
    liveTickets.set(channelId, {
      events: [],
      edits: new Map(),
      deletions: []
    });
  }
  return liveTickets.get(channelId);
}

function recordTicketEvent(channelId, text) {
  if (!channelId) return;
  const state = ensureTicketState(channelId);
  state.events.push({
    time: new Date().toISOString().replace('T', ' ').slice(0, 16),
    text
  });
}

function getStaffRoleIds() {
  const extraIds = (process.env.STAFF_ROLE_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);
  return [...new Set([REQUIRED_STAFF_ROLE_ID, ...extraIds])];
}

function loadCommands() {
  const commandsPath = path.join(__dirname, 'commands');
  const commandFiles = fs.existsSync(commandsPath)
    ? fs.readdirSync(commandsPath).filter((file) => file.endsWith('.js'))
    : [];

  const slashData = [];
  for (const file of commandFiles) {
    const filePath = path.join(commandsPath, file);
    const command = require(filePath);
    if (command?.data?.name && typeof command.execute === 'function') {
      client.commands.set(command.data.name, command);
      slashData.push(command.data.toJSON());
    }
  }
  return slashData;
}

async function syncCommands(slashData) {
  const token = process.env.DISCORD_TOKEN;
  const clientId = process.env.CLIENT_ID || client.application?.id;
  if (!token || !clientId) return;

  const rest = new REST({ version: '10' }).setToken(token);
  const guildId = process.env.GUILD_ID;

  try {
    if (guildId) {
      await rest.put(Routes.applicationGuildCommands(clientId, guildId), { body: slashData });
    } else {
      await rest.put(Routes.applicationCommands(clientId), { body: slashData });
    }
  } catch (err) {
    console.error('Command sync error:', err);
  }
}

function sanitizeChannelName(input, fallback = 'تذكرة') {
  const cleaned = String(input || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^\u0600-\u06ffa-z0-9_-]+/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 90);
  return cleaned || fallback;
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&')
    .replace(/</g, '<')
    .replace(/>/g, '>')
    .replace(/"/g, '"');
}

async function isStaff(interaction) {
  const guild = interaction.guild;
  if (!guild) return false;

  const member =
    interaction.member && interaction.member.roles
      ? interaction.member
      : await guild.members.fetch(interaction.user.id).catch(() => null);

  if (!member) return false;
  if (member.permissions?.has(PermissionsBitField.Flags.Administrator)) return true;
  if (member.permissions?.has(PermissionsBitField.Flags.ManageChannels)) return true;

  const staffRoleIds = getStaffRoleIds();
  return staffRoleIds.some((roleId) => member.roles?.cache?.has(roleId));
}

function buildTicketActionRow(channelId) {
  const claimerId = claimedTickets.get(channelId);
  const claimButton = claimerId
    ? new ButtonBuilder()
        .setCustomId('tm_unclaim_ticket')
        .setLabel('إلغاء الاستلام')
        .setEmoji('🙋')
        .setStyle(ButtonStyle.Primary)
    : new ButtonBuilder()
        .setCustomId('tm_claim_ticket')
        .setLabel('استلام')
        .setEmoji('🙋')
        .setStyle(ButtonStyle.Success);

  const renameButton = new ButtonBuilder()
    .setCustomId('tm_rename_ticket_modal')
    .setLabel('إعادة تسمية')
    .setEmoji('✏️')
    .setStyle(ButtonStyle.Secondary);

  const lockButton = new ButtonBuilder()
    .setCustomId('tm_lock_ticket')
    .setLabel(lockedTickets.has(channelId) ? 'فتح' : 'إغلاق')
    .setEmoji('🔒')
    .setStyle(ButtonStyle.Danger);

  const closeReasonButton = new ButtonBuilder()
    .setCustomId('tm_close_ticket_modal')
    .setLabel('إغلاق مع سبب')
    .setEmoji('📝')
    .setStyle(ButtonStyle.Danger);

  return new ActionRowBuilder().addComponents(
    claimButton,
    renameButton,
    lockButton,
    closeReasonButton
  );
}

function formatMessageEntry(message, liveState) {
  const time = new Date(message.createdTimestamp).toISOString().replace('T', ' ').slice(0, 16);
  const author = message.author?.tag || 'Unknown';
  const authorId = message.author?.id || 'unknown';
  const content = message.content || '';
  const attachments = [...(message.attachments?.values() || [])].map((att) => ({
    url: att.url,
    name: att.name || 'attachment',
    isImage: Boolean(att.contentType?.startsWith('image/')) || /\.(png|jpe?g|gif|webp)$/i.test(att.url)
  }));

  const embedsSummary = (message.embeds || []).map((emb) => ({
    title: emb.title || '',
    description: emb.description || ''
  }));

  const editHistory = liveState?.edits?.get(message.id) || [];

  return {
    id: message.id,
    time,
    author,
    authorId,
    content,
    attachments,
    embedsSummary,
    editHistory
  };
}

function buildTranscriptData(messages, meta, liveState) {
  const sorted = [...messages].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
  const imageUrls = [];

  const entries = sorted.map((m) => {
    const entry = formatMessageEntry(m, liveState);
    for (const att of entry.attachments) {
      if (att.isImage) imageUrls.push(att.url);
    }
    return entry;
  });

  const events = liveState?.events || [];
  const deletions = liveState?.deletions || [];

  // صفحات نصية للعرض داخل ديسكورد عند الضغط على View Log
  const pages = [];
  let current = '';

  const headerBlock = [
    `📌 **القسم:** ${meta.sectionLabel}`,
    `👤 **صاحب التذكرة:** <@${meta.ownerId}>`,
    `🔒 **أغلقها:** <@${meta.closedById}>`,
    `📝 **السبب:** ${meta.reason || 'بدون سبب'}`,
    `💬 **الرسائل:** ${entries.length} | 🖼 **الصور:** ${imageUrls.length} | 🗑 **المحذوفة:** ${deletions.length}`
  ].join('\n');

  for (const e of entries) {
    const attText = e.attachments.length
      ? '\n' + e.attachments.map((a) => `   📎 [${a.name}](${a.url})`).join('\n')
      : '';
    const editText = e.editHistory.length
      ? `\n   ✏️ _تم التعديل (${e.editHistory.length}x) — آخر نص سابق:_ ${e.editHistory[e.editHistory.length - 1].oldContent || '_بدون نص_'}`
      : '';
    const embText = e.embedsSummary.length
      ? '\n' + e.embedsSummary.map((em) => `   📦 Embed: ${em.title || em.description || 'محتوى'}`).join('\n')
      : '';

    const line = `**[${e.time}] ${e.author}:** ${e.content || '_بدون نص_'}${attText}${editText}${embText}`;
    if ((current + '\n\n' + line).length > 1800) {
      pages.push(current);
      current = line;
    } else {
      current = current ? `${current}\n\n${line}` : line;
    }
  }

  if (deletions.length) {
    const delSection =
      '**🗑 رسائل تم حذفها داخل التذكرة:**\n' +
      deletions
        .map((d) => `• [${d.time}] **${d.author}:** ${d.content || '_بدون نص_'}`)
        .join('\n');
    if ((current + '\n\n' + delSection).length > 1800) {
      if (current) pages.push(current);
      current = delSection;
    } else {
      current = current ? `${current}\n\n${delSection}` : delSection;
    }
  }

  if (events.length) {
    const evSection =
      '**⚡ سجل الأحداث داخل التذكرة:**\n' +
      events.map((ev) => `• [${ev.time}] ${ev.text}`).join('\n');
    if ((current + '\n\n' + evSection).length > 1800) {
      if (current) pages.push(current);
      current = evSection;
    } else {
      current = current ? `${current}\n\n${evSection}` : evSection;
    }
  }

  if (!pages.length) {
    pages.push(current || 'لا توجد رسائل مسجلة في هذه التذكرة.');
  } else if (current) {
    pages.push(current);
  }

  const pageEmbeds = pages.map((text, index) => {
    const emb = new EmbedBuilder()
      .setColor(0x1D6FE5)
      .setTitle(`سجل التذكرة • ${meta.channelName}`)
      .setDescription(`${index === 0 ? `${headerBlock}\n\n---\n\n` : ''}${text}`.slice(0, 4000))
      .setFooter({ text: `صفحة ${index + 1} من ${pages.length} • TM MARKET` })
      .setTimestamp();

    if (index === 0 && imageUrls[0]) {
      emb.setImage(imageUrls[0]);
    }
    return emb;
  });

  // ملف HTML لعرض كل الرسائل والصور والتعديلات والمحذوفات والأحداث
  const htmlMessages = entries
    .map((e) => {
      const imgs = e.attachments
        .filter((a) => a.isImage)
        .map(
          (a) =>
            `<div class="att"><a href="${escapeHtml(a.url)}" target="_blank"><img src="${escapeHtml(a.url)}" alt="${escapeHtml(a.name)}" /></a></div>`
        )
        .join('');
      const files = e.attachments
        .filter((a) => !a.isImage)
        .map((a) => `<div class="file"><a href="${escapeHtml(a.url)}" target="_blank">${escapeHtml(a.name)}</a></div>`)
        .join('');
      const editsHtml = e.editHistory.length
        ? `<div class="edits"><strong>تعديلات سابقة:</strong><ul>${e.editHistory
            .map((ed) => `<li>[${escapeHtml(ed.time)}] ${escapeHtml(ed.oldContent || 'بدون نص')}</li>`)
            .join('')}</ul></div>`
        : '';

      return `
        <div class="msg">
          <div class="meta"><span class="author">${escapeHtml(e.author)}</span> <span class="time">${escapeHtml(e.time)}</span></div>
          <div class="body">${escapeHtml(e.content) || '<em>بدون نص</em>'}</div>
          ${imgs}${files}${editsHtml}
        </div>`;
    })
    .join('\n');

  const htmlDeletions = deletions.length
    ? `<h2>الرسائل المحذوفة</h2>` +
      deletions
        .map(
          (d) =>
            `<div class="msg del"><div class="meta"><span class="author">${escapeHtml(d.author)}</span> <span class="time">${escapeHtml(d.time)}</span></div><div class="body">${escapeHtml(d.content) || '<em>بدون نص</em>'}</div></div>`
        )
        .join('\n')
    : '';

  const htmlEvents = events.length
    ? `<h2>سجل الأحداث</h2><ul>` +
      events.map((ev) => `<li>[${escapeHtml(ev.time)}] ${escapeHtml(ev.text)}</li>`).join('\n') +
      `</ul>`
    : '';

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
<meta charset="utf-8" />
<title>سجل التذكرة - ${escapeHtml(meta.channelName)}</title>
<style>
  body { font-family: system-ui, sans-serif; background: #0f172a; color: #e2e8f0; margin: 0; padding: 24px; }
  .card { max-width: 920px; margin: auto; background: #1e293b; border-radius: 12px; padding: 20px; }
  h1 { margin: 0 0 12px; font-size: 20px; color: #60a5fa; }
  h2 { margin: 24px 0 10px; font-size: 16px; color: #93c5fd; }
  .info { display: flex; gap: 16px; flex-wrap: wrap; font-size: 14px; color: #cbd5e1; margin-bottom: 20px; border-bottom: 1px solid #334155; padding-bottom: 12px; }
  .msg { background: #0f172a; border-radius: 8px; padding: 12px; margin-bottom: 10px; }
  .msg.del { border-right: 4px solid #ef4444; }
  .meta { font-size: 12px; color: #94a3b8; margin-bottom: 6px; }
  .author { font-weight: 700; color: #93c5fd; }
  .body { white-space: pre-wrap; line-height: 1.6; }
  .edits { margin-top: 8px; font-size: 12px; color: #fbbf24; }
  .att img { max-width: 420px; max-height: 320px; border-radius: 8px; margin-top: 8px; display: block; }
  .file a { color: #38bdf8; display: inline-block; margin-top: 6px; }
</style>
</head>
<body>
  <div class="card">
    <h1>سجل التذكرة: ${escapeHtml(meta.channelName)} (${escapeHtml(meta.sectionLabel)})</h1>
    <div class="info">
      <div>صاحب التذكرة: <strong>${escapeHtml(meta.ownerId)}</strong></div>
      <div>أغلقها: <strong>${escapeHtml(meta.closedById)}</strong></div>
      <div>السبب: <strong>${escapeHtml(meta.reason || 'بدون سبب')}</strong></div>
      <div>الرسائل: <strong>${entries.length}</strong></div>
      <div>الصور: <strong>${imageUrls.length}</strong></div>
      <div>المحذوفة: <strong>${deletions.length}</strong></div>
    </div>
    ${htmlMessages || '<p>لا توجد رسائل.</p>'}
    ${htmlDeletions}
    ${htmlEvents}
  </div>
</body>
</html>`;

  return {
    meta,
    entries,
    events,
    deletions,
    pageEmbeds,
    imageUrls,
    messageCount: entries.length,
    htmlContent: html
  };
}

async function saveTranscriptToDisk(transcriptId, payload) {
  await fsp.mkdir(LOGS_DIR, { recursive: true });
  const filePath = path.join(LOGS_DIR, `${transcriptId}.json`);
  const serializable = {
    meta: payload.meta,
    entries: payload.entries,
    events: payload.events,
    deletions: payload.deletions,
    imageUrls: payload.imageUrls,
    htmlContent: payload.htmlContent
  };
  await fsp.writeFile(filePath, JSON.stringify(serializable, null, 2), 'utf8');
}

async function loadTranscriptEntry(transcriptId) {
  const cached = transcripts.get(transcriptId);
  if (cached) return cached;

  const filePath = path.join(LOGS_DIR, `${transcriptId}.json`);
  try {
    const raw = await fsp.readFile(filePath, 'utf8');
    const data = JSON.parse(raw);

    // إعادة بناء الصفحات من البيانات المحفوظة
    const syntheticMessages = (data.entries || []).map((e) => ({
      id: e.id,
      createdTimestamp: Date.parse(e.time.replace(' ', 'T') + ':00Z') || Date.now(),
      author: { tag: e.author, id: e.authorId },
      content: e.content,
      attachments: new Map((e.attachments || []).map((a, idx) => [String(idx), a])),
      embeds: e.embedsSummary || []
    }));

    const editsMap = new Map();
    for (const e of data.entries || []) {
      if (e.editHistory?.length) editsMap.set(e.id, e.editHistory);
    }

    const rebuilt = buildTranscriptData(syntheticMessages, data.meta, {
      events: data.events || [],
      edits: editsMap,
      deletions: data.deletions || []
    });

    const entry = {
      meta: data.meta,
      pageEmbeds: rebuilt.pageEmbeds,
      imageUrls: data.imageUrls || [],
      htmlContent: data.htmlContent || rebuilt.htmlContent,
      page: 0
    };
    transcripts.set(transcriptId, entry);
    return entry;
  } catch {
    return null;
  }
}

async function updateTicketStatusEmbed(message, channelId) {
  const oldEmbed = message.embeds?.[0];
  if (!oldEmbed) return;

  const claimerId = claimedTickets.get(channelId);
  const statusText = lockedTickets.has(channelId) ? 'مقفلة 🔒' : 'مفتوحة 🟢';
  const claimerText = claimerId ? `<@${claimerId}>` : 'لم يتم الاستلام';

  const baseFields = (oldEmbed.fields || []).filter(
    (f) => !['الحالة', 'المستلم'].includes(f.name)
  );

  const updatedEmbed = EmbedBuilder.from(oldEmbed).setFields(
    ...baseFields,
    { name: 'الحالة', value: statusText, inline: true },
    { name: 'المستلم', value: claimerText, inline: true }
  );

  await message
    .edit({
      embeds: [updatedEmbed],
      components: [buildTicketActionRow(channelId)]
    })
    .catch(() => {});
}

async function createTicketChannel(guild, user, choice, parentId = null, referenceNote = '') {
  const section = SECTIONS[choice] || SECTIONS.support;
  const userKey = `${guild.id}:${user.id}:${choice}`;
  const userPart = sanitizeChannelName(user.username, 'عضو');
  const channelName = sanitizeChannelName(`${section.prefix}-${userPart}`, section.prefix);
  const topic = `owner:${user.id}|section:${choice}|key:${userKey}`;
  const staffRoleIds = getStaffRoleIds();

  const overwrites = [
    { id: guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
    {
      id: user.id,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory,
        PermissionsBitField.Flags.AttachFiles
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

  for (const roleId of staffRoleIds) {
    overwrites.push({
      id: roleId,
      allow: [
        PermissionsBitField.Flags.ViewChannel,
        PermissionsBitField.Flags.SendMessages,
        PermissionsBitField.Flags.ReadMessageHistory
      ]
    });
  }

  const ticketChannel = await guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    parent: parentId,
    topic,
    permissionOverwrites: overwrites
  });

  ensureTicketState(ticketChannel.id);
  recordTicketEvent(ticketChannel.id, `تم فتح التذكرة بواسطة <@${user.id}> في قسم ${section.label}.`);

  if (section.isOrder) {
    openTickets.set(userKey, ticketChannel.id);
  }

  const staffMentions = staffRoleIds.length
    ? staffRoleIds.map((id) => `<@&${id}>`).join(' ')
    : '';

  const description = [
    `مرحباً <@${user.id}> في قسم **${section.label}**.`,
    section.intro,
    referenceNote ? `\n${referenceNote}` : '',
    '',
    '**لإتمام طلبك بدقة، يُرجى تزويدنا بالبيانات التالية:**',
    ...section.fields,
    '',
    'تنويه تنظيمي: يُرجى عدم منشن الإدارة أو البائعين داخل التذكرة؛ تم إشعار الفريق المختص وسيتم خدمتك فوراً.'
  ]
    .filter(Boolean)
    .join('\n');

  const ticketEmbed = new EmbedBuilder()
    .setColor(0x1D6FE5)
    .setTitle(`مرحباً بك في ${channelName}`)
    .setDescription(description)
    .addFields(
      { name: 'صاحب التذكرة', value: `<@${user.id}>`, inline: true },
      { name: 'القسم', value: section.label, inline: true },
      { name: 'الحالة', value: 'مفتوحة 🟢', inline: true },
      { name: 'المستلم', value: 'لم يتم الاستلام', inline: true }
    )
    .setFooter({ text: 'نظام التذاكر • TM MARKET' })
    .setTimestamp();

  await ticketChannel.send({
    content: `<@${user.id}> ${staffMentions}`.trim(),
    embeds: [ticketEmbed],
    components: [buildTicketActionRow(ticketChannel.id)]
  });

  return ticketChannel;
}

async function closeAndLogTicket(interaction, reason) {
  const channel = interaction.channel;
  if (!channel || !channel.isTextBased()) {
    await interaction.reply({ content: 'تعذر الوصول إلى قناة التذكرة.', flags: MessageFlags.Ephemeral });
    return;
  }

  const topic = channel.topic || '';
  const ownerMatch = topic.match(/owner:(\d+)/);
  const sectionMatch = topic.match(/section:([^|]+)/);
  const keyMatch = topic.match(/key:([^|]+)/);

  if (keyMatch) {
    openTickets.delete(keyMatch[1]);
  }
  claimedTickets.delete(channel.id);
  lockedTickets.delete(channel.id);

  recordTicketEvent(channel.id, `تم إغلاق التذكرة بواسطة <@${interaction.user.id}> — السبب: ${reason || 'بدون سبب'}.`);

  const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => new Map());
  const sectionKey = sectionMatch?.[1] || 'support';
  const ownerId = ownerMatch?.[1] || interaction.user.id;
  const meta = {
    ownerId,
    closedById: interaction.user.id,
    sectionKey,
    sectionLabel: SECTIONS[sectionKey]?.label || sectionKey,
    channelName: channel.name,
    reason
  };

  const liveState = ensureTicketState(channel.id);
  const transcript = buildTranscriptData([...fetched.values()], meta, liveState);
  const transcriptId = `${Date.now()}-${channel.id}`;

  transcripts.set(transcriptId, {
    meta,
    pageEmbeds: transcript.pageEmbeds,
    imageUrls: transcript.imageUrls,
    htmlContent: transcript.htmlContent,
    page: 0
  });
  await saveTranscriptToDisk(transcriptId, transcript).catch((err) =>
    console.error('Failed to save transcript to disk:', err)
  );
  liveTickets.delete(channel.id);

  const logChannel = await client.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
  if (logChannel?.isTextBased()) {
    const summaryEmbed = new EmbedBuilder()
      .setColor(0x1D6FE5)
      .setTitle(`إغلاق تذكرة • ${channel.name}`)
      .addFields(
        { name: 'القسم', value: meta.sectionLabel, inline: true },
        { name: 'صاحب التذكرة', value: `<@${ownerId}>`, inline: true },
        { name: 'أغلقها', value: `<@${interaction.user.id}>`, inline: true },
        { name: 'الرسائل', value: `${transcript.messageCount}`, inline: true },
        { name: 'الصور', value: `${transcript.imageUrls.length}`, inline: true },
        { name: 'السبب', value: reason || 'بدون سبب', inline: false }
      )
      .setFooter({ text: 'نظام التذاكر • TM MARKET' })
      .setTimestamp();

    const logRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`tm_view_log:${transcriptId}`)
        .setLabel('View Log')
        .setEmoji('📄')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId(`tm_reopen_ticket:${transcriptId}`)
        .setLabel('فتح تذكرة')
        .setEmoji('🔓')
        .setStyle(ButtonStyle.Success)
    );

    await logChannel.send({
      embeds: [summaryEmbed],
      components: [logRow]
    });
  }

  await interaction.reply({ content: 'سيتم إغلاق التذكرة وإرسال اللوق...' });
  setTimeout(() => channel.delete().catch(() => {}), 2000);
}

client.on('messageUpdate', (oldMessage, newMessage) => {
  if (!newMessage?.guildId || !liveTickets.has(newMessage.channelId)) return;
  if (oldMessage?.content === newMessage?.content) return;

  const state = ensureTicketState(newMessage.channelId);
  const list = state.edits.get(newMessage.id) || [];
  list.push({
    time: new Date().toISOString().replace('T', ' ').slice(0, 16),
    oldContent: oldMessage?.content || ''
  });
  state.edits.set(newMessage.id, list);
  recordTicketEvent(
    newMessage.channelId,
    `تم تعديل رسالة بواسطة ${newMessage.author?.tag || 'مستخدم'}.`
  );
});

client.on('messageDelete', (message) => {
  if (!message?.guildId || !liveTickets.has(message.channelId)) return;
  const state = ensureTicketState(message.channelId);
  state.deletions.push({
    time: new Date().toISOString().replace('T', ' ').slice(0, 16),
    author: message.author?.tag || 'Unknown',
    content: message.content || ''
  });
  recordTicketEvent(
    message.channelId,
    `تم حذف رسالة لـ ${message.author?.tag || 'مستخدم'}.`
  );
});

client.on('channelDelete', (channel) => {
  claimedTickets.delete(channel.id);
  lockedTickets.delete(channel.id);
  liveTickets.delete(channel.id);
  const topic = channel.topic || '';
  const keyMatch = topic.match(/key:([^|]+)/);
  if (keyMatch) {
    openTickets.delete(keyMatch[1]);
  }
});

const slashPayload = loadCommands();

client.once('clientReady', async () => {
  console.log(`Logged in as ${client.user.tag}`);
  await syncCommands(slashPayload);
});

client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      const command = client.commands.get(interaction.commandName);
      if (!command) return;
      await command.execute(interaction);
      return;
    }

    if (interaction.isStringSelectMenu() && interaction.customId === 'tm_ticket_select') {
      const choice = interaction.values[0];

      if (choice === 'reset_menu') {
        await interaction.reply({
          content: 'تمت إعادة ضبط القائمة، يمكنك اختيار القسم الآن.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const section = SECTIONS[choice];
      if (!section) return;

      const userKey = `${interaction.guild.id}:${interaction.user.id}:${choice}`;
      if (section.isOrder && openTickets.has(userKey)) {
        const existingChannelId = openTickets.get(userKey);
        const existingChannel = await interaction.guild.channels.fetch(existingChannelId).catch(() => null);
        if (existingChannel) {
          await interaction.reply({
            content: `لديك تذكرة مفتوحة بالفعل في هذا القسم: <#${existingChannelId}>`,
            flags: MessageFlags.Ephemeral
          });
          return;
        }
        openTickets.delete(userKey);
      }

      const parentId = process.env.TICKET_CATEGORY_ID || interaction.channel.parentId || null;
      const ticketChannel = await createTicketChannel(
        interaction.guild,
        interaction.user,
        choice,
        parentId
      );

      await interaction.reply({
        content: `تم فتح التذكرة: <#${ticketChannel.id}>`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (interaction.isButton()) {
      if (interaction.customId.startsWith('tm_view_log:')) {
        if (!(await isStaff(interaction))) {
          await interaction.reply({
            content: 'عرض السجل مخصص للرتبة المحددة أو أصحاب الصلاحيات فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const transcriptId = interaction.customId.slice('tm_view_log:'.length);
        const entry = await loadTranscriptEntry(transcriptId);
        if (!entry) {
          await interaction.reply({ content: 'انتهت صلاحية هذا السجل.', flags: MessageFlags.Ephemeral });
          return;
        }

        const navRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`tm_log_page:${transcriptId}:prev`)
            .setLabel('السابق')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(entry.page === 0),
          new ButtonBuilder()
            .setCustomId(`tm_log_page:${transcriptId}:next`)
            .setLabel('التالي')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(entry.page >= entry.pageEmbeds.length - 1),
          new ButtonBuilder()
            .setCustomId(`tm_log_html:${transcriptId}`)
            .setLabel('تحميل HTML')
            .setEmoji('🌐')
            .setStyle(ButtonStyle.Secondary)
        );

        await interaction.reply({
          embeds: [entry.pageEmbeds[entry.page]],
          components: [navRow],
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (interaction.customId.startsWith('tm_log_html:')) {
        const transcriptId = interaction.customId.slice('tm_log_html:'.length);
        const entry = await loadTranscriptEntry(transcriptId);
        if (!entry?.htmlContent) {
          await interaction.reply({ content: 'ملف السجل غير متوفر.', flags: MessageFlags.Ephemeral });
          return;
        }

        const file = new AttachmentBuilder(Buffer.from(entry.htmlContent, 'utf8'), {
          name: `transcript-${sanitizeChannelName(entry.meta?.channelName, 'ticket')}.html`
        });

        await interaction.reply({
          content: 'نسخة HTML الكاملة للتذكرة:',
          files: [file],
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (interaction.customId.startsWith('tm_reopen_ticket:')) {
        if (!(await isStaff(interaction))) {
          await interaction.reply({
            content: 'إعادة فتح التذكرة مخصصة للرتبة المحددة أو أصحاب الصلاحيات فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const transcriptId = interaction.customId.slice('tm_reopen_ticket:'.length);
        const entry = await loadTranscriptEntry(transcriptId);
        if (!entry) {
          await interaction.reply({ content: 'انتهت صلاحية هذا السجل.', flags: MessageFlags.Ephemeral });
          return;
        }

        const ownerUser = await client.users.fetch(entry.meta.ownerId).catch(() => interaction.user);
        const parentId = process.env.TICKET_CATEGORY_ID || null;
        const reopened = await createTicketChannel(
          interaction.guild,
          ownerUser,
          entry.meta.sectionKey,
          parentId,
          `📌 تمت إعادة فتح التذكرة مرجعياً للسجل السابق: **${entry.meta.channelName}**`
        );

        await interaction.reply({
          content: `تم فتح تذكرة جديدة: <#${reopened.id}>`,
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      if (interaction.customId.startsWith('tm_log_page:')) {
        const restPart = interaction.customId.slice('tm_log_page:'.length);
        const lastColon = restPart.lastIndexOf(':');
        const transcriptId = restPart.slice(0, lastColon);
        const dir = restPart.slice(lastColon + 1);

        const entry = await loadTranscriptEntry(transcriptId);
        if (!entry) {
          await interaction.reply({ content: 'انتهت صلاحية هذا السجل.', flags: MessageFlags.Ephemeral });
          return;
        }

        entry.page =
          dir === 'prev'
            ? Math.max(0, entry.page - 1)
            : Math.min(entry.pageEmbeds.length - 1, entry.page + 1);

        const navRow = new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId(`tm_log_page:${transcriptId}:prev`)
            .setLabel('السابق')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(entry.page === 0),
          new ButtonBuilder()
            .setCustomId(`tm_log_page:${transcriptId}:next`)
            .setLabel('التالي')
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(entry.page >= entry.pageEmbeds.length - 1),
          new ButtonBuilder()
            .setCustomId(`tm_log_html:${transcriptId}`)
            .setLabel('تحميل HTML')
            .setEmoji('🌐')
            .setStyle(ButtonStyle.Secondary)
        );

        await interaction.update({
          embeds: [entry.pageEmbeds[entry.page]],
          components: [navRow]
        });
        return;
      }

      const staffAllowed = await isStaff(interaction);

      if (interaction.customId === 'tm_claim_ticket') {
        if (!staffAllowed) {
          await interaction.reply({
            content: 'استلام التذكرة مخصص للرتبة المحددة أو أصحاب الصلاحيات فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const currentClaimer = claimedTickets.get(interaction.channel.id);
        if (currentClaimer && currentClaimer !== interaction.user.id) {
          await interaction.reply({
            content: `هذه التذكرة مستلمة بالفعل بواسطة <@${currentClaimer}>.`,
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        claimedTickets.set(interaction.channel.id, interaction.user.id);
        recordTicketEvent(interaction.channel.id, `تم استلام التذكرة بواسطة <@${interaction.user.id}>.`);
        await updateTicketStatusEmbed(interaction.message, interaction.channel.id);
        await interaction.reply({ content: `تم استلام التذكرة بواسطة <@${interaction.user.id}>.` });
        return;
      }

      if (interaction.customId === 'tm_unclaim_ticket') {
        if (!staffAllowed) {
          await interaction.reply({
            content: 'إلغاء الاستلام مخصص للرتبة المحددة أو أصحاب الصلاحيات فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const currentClaimer = claimedTickets.get(interaction.channel.id);
        const member = interaction.member;
        const isAdmin = Boolean(member?.permissions?.has?.(PermissionsBitField.Flags.Administrator));
        if (currentClaimer && currentClaimer !== interaction.user.id && !isAdmin) {
          await interaction.reply({
            content: `فقط <@${currentClaimer}> أو الإدارة يمكنه إلغاء الاستلام.`,
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        claimedTickets.delete(interaction.channel.id);
        recordTicketEvent(interaction.channel.id, `تم إلغاء استلام التذكرة بواسطة <@${interaction.user.id}>.`);
        await updateTicketStatusEmbed(interaction.message, interaction.channel.id);
        await interaction.reply({ content: `تم إلغاء استلام التذكرة بواسطة <@${interaction.user.id}>.` });
        return;
      }

      if (interaction.customId === 'tm_rename_ticket_modal') {
        if (!staffAllowed) {
          await interaction.reply({
            content: 'إعادة تسمية التذكرة مخصصة للرتبة المحددة أو أصحاب الصلاحيات فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const modal = new ModalBuilder()
          .setCustomId('tm_rename_ticket_submit')
          .setTitle('إعادة تسمية التذكرة');

        const nameInput = new TextInputBuilder()
          .setCustomId('new_ticket_name')
          .setLabel('الاسم الجديد للتذكرة')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(90)
          .setPlaceholder('مثال: اشتراك-نتفلكس');

        modal.addComponents(new ActionRowBuilder().addComponents(nameInput));
        await interaction.showModal(modal);
        return;
      }

      if (interaction.customId === 'tm_lock_ticket') {
        if (!staffAllowed) {
          await interaction.reply({
            content: 'إغلاق التذكرة مخصص للرتبة المحددة أو أصحاب الصلاحيات فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const topic = interaction.channel?.topic || '';
        const ownerId = topic.match(/owner:(\d+)/)?.[1];
        const isLocked = lockedTickets.has(interaction.channel.id);

        if (ownerId) {
          await interaction.channel.permissionOverwrites
            .edit(ownerId, { SendMessages: isLocked })
            .catch(() => {});
        }

        if (isLocked) {
          lockedTickets.delete(interaction.channel.id);
          recordTicketEvent(interaction.channel.id, `تم فتح التذكرة بواسطة <@${interaction.user.id}>.`);
          await updateTicketStatusEmbed(interaction.message, interaction.channel.id);
          await interaction.reply({ content: `تم فتح التذكرة بواسطة <@${interaction.user.id}>.` });
        } else {
          lockedTickets.add(interaction.channel.id);
          recordTicketEvent(interaction.channel.id, `تم قفل التذكرة بواسطة <@${interaction.user.id}>.`);
          await updateTicketStatusEmbed(interaction.message, interaction.channel.id);
          await interaction.reply({ content: `تم قفل التذكرة بواسطة <@${interaction.user.id}>.` });
        }
        return;
      }

      if (interaction.customId === 'tm_close_ticket_modal') {
        if (!staffAllowed) {
          await interaction.reply({
            content: 'إغلاق التذكرة مخصص للرتبة المحددة أو أصحاب الصلاحيات فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const modal = new ModalBuilder()
          .setCustomId('tm_close_ticket_submit')
          .setTitle('إغلاق التذكرة مع سبب');

        const reasonInput = new TextInputBuilder()
          .setCustomId('close_reason')
          .setLabel('سبب الإغلاق')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setPlaceholder('اكتب سبب الإغلاق ثم اضغط Enter');

        modal.addComponents(new ActionRowBuilder().addComponents(reasonInput));
        await interaction.showModal(modal);
      }
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === 'tm_rename_ticket_submit') {
      if (!(await isStaff(interaction))) {
        await interaction.reply({
          content: 'إعادة تسمية التذكرة مخصصة للرتبة المحددة أو أصحاب الصلاحيات فقط.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const rawName = interaction.fields.getTextInputValue('new_ticket_name');
      const finalName = sanitizeChannelName(rawName, 'تذكرة');
      await interaction.channel.setName(finalName);
      recordTicketEvent(
        interaction.channel.id,
        `تم تغيير اسم التذكرة إلى **${finalName}** بواسطة <@${interaction.user.id}>.`
      );
      await interaction.reply({
        content: `تم تغيير اسم التذكرة إلى **${finalName}** بواسطة <@${interaction.user.id}>.`
      });
      return;
    }

    if (interaction.isModalSubmit() && interaction.customId === 'tm_close_ticket_submit') {
      if (!(await isStaff(interaction))) {
        await interaction.reply({
          content: 'إغلاق التذكرة مخصص للرتبة المحددة أو أصحاب الصلاحيات فقط.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const reason = interaction.fields.getTextInputValue('close_reason')?.trim() || 'بدون سبب';
      await closeAndLogTicket(interaction, reason);
    }
  } catch (err) {
    console.error('Interaction error:', err);
    if (!interaction.replied && !interaction.deferred) {
      await interaction
        .reply({ content: 'حدث خطأ أثناء تنفيذ العملية.', flags: MessageFlags.Ephemeral })
        .catch(() => {});
    }
  }
});

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('Missing DISCORD_TOKEN environment variable.');
  process.exit(1);
}

client.login(token);
