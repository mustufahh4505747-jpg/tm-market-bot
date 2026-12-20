const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const {
  Client,
  Collection,
  GatewayIntentBits,
  Partials,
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
const WELCOME_CHANNEL_ID = process.env.WELCOME_CHANNEL_ID || '1583691518592421888';
const REQUIRED_STAFF_ROLE_ID = '1583693451700998164';
const AUTO_JOIN_ROLE_ID = process.env.AUTO_JOIN_ROLE_ID || '1584006980459176098';
const LOGS_DIR = path.join(__dirname, 'ticket_logs');

const TAX_EMOJI_ID = '1583970404094054461';
const WELCOME_EMOJI_ID = '1583989129882902709';

const AUTO_BANNER_URL =
  process.env.AUTO_BANNER_URL ||
  'https://media.discordapp.net/attachments/1582609424479027200/1583933757478412388/tmmm.webp?ex=6b2830c3&is=6b26df43&hm=d8dd60b4ecc7e5b2a18df8bb1e0a102a2d971d3f0aa57a3c0799f867325c6545&format=webp&width=1536&height=192';

const ORDER_BUTTON_URL = (process.env.ORDER_BUTTON_URL || '').trim();

const TAX_CHANNEL_IDS = new Set([
  '1583609939572555806'
]);

const AUTO_BANNER_CHANNEL_IDS = new Set([
  '1583607964240183437',
  '1583594118955929671',
  '1583608410417664174',
  '1584020818671702146',
  '1583608002420932789',
  '1583962816405180497',
  '1583962532497072249',
  '1583963090909790351',
  '1583714092609441883',
  '1583608447574999142',
  '1583962945619107840',
  '1583608482140262420',
  '1583608517665755236',
  '1583608558279196815',
  '1583609939572555806',
  '1583605564796043325',
  '1583605660237692978',
  '1583605716910997554',
  '1583605752768233685',
  '1583605787107008645',
  '1583594936022995005',
  '1583606319003336886',
  '1583606497705988116',
  '1583606938879524914'
]);

const REPOST_WEBHOOK_CHANNEL_IDS = new Set([
  '1583608410417664174',
  '1583608482140262420',
  '1583962532497072249',
  '1583963090909790351'
]);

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
    GatewayIntentBits.GuildMembers,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Message, Partials.Channel]
});

client.commands = new Collection();
const transcripts = new Map();
const liveTickets = new Map();
const openTickets = new Map();
const claimedTickets = new Map();
const lockedTickets = new Set();
const autoBannerCooldown = new Map();
let commandsSynced = false;

function rtl(text) {
  return `\u200F${String(text || '')}`;
}

function formatCustomEmoji(emojiId, fallbackName = 'emoji') {
  if (!emojiId) return '';
  const cached = client.emojis.cache.get(emojiId);
  const name = cached?.name || fallbackName;
  const animated = cached?.animated ? 'a' : '';
  return `<${animated}:${name}:${emojiId}>`;
}

function getTaxEmoji() {
  return formatCustomEmoji(TAX_EMOJI_ID, 'tax');
}

function getWelcomeEmoji() {
  return formatCustomEmoji(WELCOME_EMOJI_ID, 'spark');
}

function parseTaxAmount(raw) {
  const cleaned = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/,/g, '')
    .replace(/\s+/g, '');

  const match = cleaned.match(/^(\d+(?:\.\d+)?)([kmbt])?$/);
  if (!match) return null;

  const value = Number(match[1]);
  if (!Number.isFinite(value) || value <= 0) return null;

  const multipliers = { k: 1e3, m: 1e6, b: 1e9, t: 1e12 };
  const mult = match[2] ? multipliers[match[2]] : 1;
  return Math.round(value * mult);
}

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
    try {
      const command = require(filePath);
      if (command?.data?.name && typeof command.execute === 'function') {
        client.commands.set(command.data.name, command);
        slashData.push(command.data.toJSON());
      }
    } catch (err) {
      console.error(`Failed to load command ${file}:`, err);
    }
  }
  return slashData;
}

async function syncCommands(slashData) {
  if (commandsSynced) return;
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
    commandsSynced = true;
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

  const addMemberButton = new ButtonBuilder()
    .setCustomId('tm_add_member_modal')
    .setLabel('إضافة عضو')
    .setEmoji('➕')
    .setStyle(ButtonStyle.Secondary);

  const closeReasonButton = new ButtonBuilder()
    .setCustomId('tm_close_ticket_modal')
    .setLabel('إغلاق مع سبب')
    .setEmoji('📝')
    .setStyle(ButtonStyle.Danger);

  return new ActionRowBuilder().addComponents(
    claimButton,
    renameButton,
    lockButton,
    addMemberButton,
    closeReasonButton
  );
}

function formatMessageEntry(message, liveState) {
  const time = new Date(message.createdTimestamp).toISOString().replace('T', ' ').slice(0, 16);
  const author = message.author?.tag || 'Unknown';
  const authorId = message.author?.id || 'unknown';
  const content = message.content || '';
  const rawAttachments =
    message.attachments instanceof Map
      ? [...message.attachments.values()]
      : [...(message.attachments?.values?.() || message.attachments || [])];

  const attachments = rawAttachments.map((att) => ({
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

function buildPageEmbedsFromEntries(entries, events, deletions, meta, imageUrls) {
  const pages = [];
  let current = '';

  const headerBlock = [
    rtl(`📌 **القسم:** ${meta.sectionLabel}`),
    rtl(`👤 **صاحب التذكرة:** <@${meta.ownerId}>`),
    rtl(`🔒 **أغلقها:** <@${meta.closedById}>`),
    rtl(`📝 **السبب:** ${meta.reason}`),
    rtl(`💬 **الرسائل:** ${entries.length} | 🖼 **الصور:** ${imageUrls.length} | 🗑 **المحذوفة:** ${deletions.length}`)
  ].join('\n');

  for (const e of entries) {
    const attText = e.attachments?.length
      ? '\n' + e.attachments.map((a) => rtl(`   📎 [${a.name}](${a.url})`)).join('\n')
      : '';
    const editText = e.editHistory?.length
      ? '\n' + rtl(`   ✏️ _تم التعديل (${e.editHistory.length}x) — السابق:_ ${e.editHistory[e.editHistory.length - 1].oldContent || '_بدون نص_'}`)
      : '';
    const embText = e.embedsSummary?.length
      ? '\n' + e.embedsSummary.map((em) => rtl(`   📦 Embed: ${em.title || em.description || 'محتوى'}`)).join('\n')
      : '';

    const line = rtl(`\`[${e.time}]\` **${e.author}:** ${e.content || '_بدون نص_'}${attText}${editText}${embText}`);
    if ((current + '\n\n' + line).length > 1800) {
      pages.push(current);
      current = line;
    } else {
      current = current ? `${current}\n\n${line}` : line;
    }
  }

  if (deletions.length) {
    const delSection =
      rtl('**🗑 رسائل تم حذفها داخل التذكرة:**\n') +
      deletions
        .map((d) => rtl(`• \`[${d.time}]\` **${d.author}:** ${d.content || '_بدون نص_'}`))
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
      rtl('**⚡ سجل الأحداث داخل التذكرة:**\n') +
      events.map((ev) => rtl(`• \`[${ev.time}]\` ${ev.text}`)).join('\n');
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

  return pages.map((text, index) => {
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
  const pageEmbeds = buildPageEmbedsFromEntries(entries, events, deletions, meta, imageUrls);

  return {
    meta,
    entries,
    events,
    deletions,
    pageEmbeds,
    imageUrls,
    messageCount: entries.length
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
    imageUrls: payload.imageUrls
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

    const entries = data.entries || [];
    const events = data.events || [];
    const deletions = data.deletions || [];
    const imageUrls = data.imageUrls || [];
    const pageEmbeds = buildPageEmbedsFromEntries(entries, events, deletions, data.meta, imageUrls);

    const entry = {
      meta: data.meta,
      pageEmbeds,
      imageUrls,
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

async function sendTranscriptToOwnerDM(ownerId, meta, transcript) {
  const ownerUser = await client.users.fetch(ownerId).catch(() => null);
  if (!ownerUser) return false;

  const dmSummary = new EmbedBuilder()
    .setColor(0x1D6FE5)
    .setTitle(`تم إغلاق تذكرتك • ${meta.channelName}`)
    .addFields(
      { name: 'القسم', value: meta.sectionLabel, inline: true },
      { name: 'أغلقها', value: `<@${meta.closedById}>`, inline: true },
      { name: 'السبب', value: meta.reason, inline: false }
    )
    .setFooter({ text: 'نظام التذاكر • TM MARKET' })
    .setTimestamp();

  try {
    await ownerUser.send({ embeds: [dmSummary] });
    const pages = (transcript.pageEmbeds || []).filter(Boolean).slice(0, 5);
    for (const emb of pages) {
      await ownerUser.send({ embeds: [emb] });
    }
    return true;
  } catch {
    return false;
  }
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

  recordTicketEvent(channel.id, `تم إغلاق التذكرة بواسطة <@${interaction.user.id}> — السبب: ${reason}.`);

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
    page: 0
  });
  await saveTranscriptToDisk(transcriptId, transcript).catch((err) =>
    console.error('Failed to save transcript to disk:', err)
  );
  liveTickets.delete(channel.id);

  await sendTranscriptToOwnerDM(ownerId, meta, transcript);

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
        { name: 'السبب', value: reason, inline: false }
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

  await interaction.reply({ content: 'سيتم إغلاق التذكرة وإرسال السجل لصاحب التذكرة واللوق...' });
  setTimeout(() => channel.delete().catch(() => {}), 2000);
}

async function getOrCreateChannelWebhook(channel) {
  const hooks = await channel.fetchWebhooks().catch(() => null);
  const existing = hooks?.find((h) => h.owner?.id === client.user.id && h.name === 'TM_Repost_Hook');
  if (existing) return existing;
  return channel.createWebhook({
    name: 'TM_Repost_Hook',
    avatar: client.user.displayAvatarURL()
  });
}

function safeFileName(name, index) {
  const cleaned = String(name || `attachment_${index + 1}.png`)
    .replace(/[\\/:*?"<>|]+/g, '_')
    .slice(0, 100);
  return cleaned || `attachment_${index + 1}.png`;
}

async function downloadAttachmentsAsFiles(attachments) {
  if (typeof fetch !== 'function') return { files: [], fallbackUrls: [] };
  const files = [];
  const fallbackUrls = [];
  let idx = 0;

  for (const att of attachments.values()) {
    idx += 1;
    if (!att?.url) continue;
    try {
      const response = await fetch(att.url);
      if (!response.ok) {
        fallbackUrls.push(att.url);
        continue;
      }
      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      if (!buffer.length) {
        fallbackUrls.push(att.url);
        continue;
      }
      files.push(new AttachmentBuilder(buffer, { name: safeFileName(att.name, idx) }));
    } catch {
      fallbackUrls.push(att.url);
    }
  }
  return { files, fallbackUrls };
}

async function sendBannerToChannel(channel) {
  if (!AUTO_BANNER_URL || !channel?.isTextBased()) return;

  if (typeof fetch === 'function') {
    try {
      const response = await fetch(AUTO_BANNER_URL);
      if (response.ok) {
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length) {
          const extMatch = AUTO_BANNER_URL.match(/\.(png|jpe?g|gif|webp)(?:[?#]|$)/i);
          const fileName = `banner.${extMatch ? extMatch[1].toLowerCase() : 'webp'}`;
          await channel.send({ files: [new AttachmentBuilder(buffer, { name: fileName })] });
          return;
        }
      }
    } catch {
      // Fall back to direct URL below
    }
  }

  await channel.send({ files: [AUTO_BANNER_URL] }).catch(() => {});
}

client.on('guildMemberAdd', async (member) => {
  try {
    if (AUTO_JOIN_ROLE_ID) {
      const role =
        member.guild.roles.cache.get(AUTO_JOIN_ROLE_ID) ||
        (await member.guild.roles.fetch(AUTO_JOIN_ROLE_ID).catch(() => null));
      if (role) {
        await member.roles.add(role).catch((err) => {
          console.error('Failed to assign auto join role:', err);
        });
      }
    }

    if (!WELCOME_CHANNEL_ID) return;
    const channel = await member.guild.channels.fetch(WELCOME_CHANNEL_ID).catch(() => null);
    if (!channel?.isTextBased()) return;

    const emoji = getWelcomeEmoji();
    await channel.send({
      content: `نورت **TM MARKET** <@${member.id}> ${emoji}`
    });

    await sendBannerToChannel(channel);
  } catch (err) {
    console.error('Welcome handler error:', err);
  }
});

client.on('messageCreate', async (message) => {
  try {
    if (!message.guild || message.author?.bot || message.webhookId) return;

    if (TAX_CHANNEL_IDS.has(message.channel.id)) {
      const amount = parseTaxAmount(message.content);
      if (amount !== null) {
        const tax = Math.ceil(amount * (0.05 / 0.95));
        const total = amount + tax;
        const emoji = getTaxEmoji();

        await message.reply({ content: `> ${emoji} your tax \`${total}\`` }).catch(() => {});

        if (AUTO_BANNER_CHANNEL_IDS.has(message.channel.id)) {
          await sendBannerToChannel(message.channel);
        }
        return;
      }
    }

    if (REPOST_WEBHOOK_CHANNEL_IDS.has(message.channel.id)) {
      const hook = await getOrCreateChannelWebhook(message.channel);
      const { files, fallbackUrls } = await downloadAttachmentsAsFiles(message.attachments);
      const contentParts = [message.content, ...fallbackUrls].filter(Boolean);

      const payload = {
        content: contentParts.length ? contentParts.join('\n') : undefined,
        username: message.member?.displayName || message.author.username,
        avatarURL: message.author.displayAvatarURL({ extension: 'png', size: 256 }),
        allowedMentions: { parse: ['users', 'roles'] }
      };

      if (files.length) {
        payload.files = files;
      }

      if (ORDER_BUTTON_URL) {
        payload.components = [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder()
              .setLabel('Order Now')
              .setStyle(ButtonStyle.Link)
              .setURL(ORDER_BUTTON_URL)
          )
        ];
      }

      await message.delete().catch(() => {});
      await hook.send(payload);

      if (AUTO_BANNER_CHANNEL_IDS.has(message.channel.id)) {
        await sendBannerToChannel(message.channel);
      }
      return;
    }

    if (AUTO_BANNER_CHANNEL_IDS.has(message.channel.id) && AUTO_BANNER_URL) {
      const lastSent = autoBannerCooldown.get(message.channel.id) || 0;
      if (Date.now() - lastSent < 1200) return;
      autoBannerCooldown.set(message.channel.id, Date.now());

      await sendBannerToChannel(message.channel);
    }
  } catch (err) {
    console.error('Auto channel handler error:', err);
  }
});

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

async function handleBotReady() {
  console.log(`Logged in as ${client.user.tag}`);
  await syncCommands(slashPayload);
}

client.once('clientReady', handleBotReady);
client.once('ready', handleBotReady);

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
            .setDisabled(entry.page >= entry.pageEmbeds.length - 1)
        );

        await interaction.reply({
          embeds: [entry.pageEmbeds[entry.page]],
          components: entry.pageEmbeds.length > 1 ? [navRow] : [],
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
            .setDisabled(entry.page >= entry.pageEmbeds.length - 1)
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

      if (interaction.customId === 'tm_add_member_modal') {
        if (!staffAllowed) {
          await interaction.reply({
            content: 'إضافة عضو للتذكرة مخصصة للرتبة المحددة أو أصحاب الصلاحيات فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const modal = new ModalBuilder()
          .setCustomId('tm_add_member_submit')
          .setTitle('إضافة عضو للتذكرة');

        const memberInput = new TextInputBuilder()
          .setCustomId('target_member_id')
          .setLabel('اكتب ID العضو أو منشن (@user)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(100)
          .setPlaceholder('مثال: 123456789012345678 أو <@123456789012345678>');

        modal.addComponents(new ActionRowBuilder().addComponents(memberInput));
        await interaction.showModal(modal);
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
          .setLabel('سبب الإغلاق (إجباري)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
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

    if (interaction.isModalSubmit() && interaction.customId === 'tm_add_member_submit') {
      if (!(await isStaff(interaction))) {
        await interaction.reply({
          content: 'إضافة عضو للتذكرة مخصصة للرتبة المحددة أو أصحاب الصلاحيات فقط.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const rawInput = interaction.fields.getTextInputValue('target_member_id')?.trim() || '';
      const targetUserId = rawInput.match(/\d{15,20}/)?.[0];

      if (!targetUserId) {
        await interaction.reply({
          content: 'الرجاء إدخال ID صحيح أو منشن للعضو.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const targetMember = await interaction.guild.members.fetch(targetUserId).catch(() => null);
      if (!targetMember) {
        await interaction.reply({
          content: 'لم يتم العثور على هذا العضو داخل السيرفر.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      await interaction.channel.permissionOverwrites.edit(targetMember.id, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true,
        AttachFiles: true
      });

      recordTicketEvent(
        interaction.channel.id,
        `تمت إضافة <@${targetMember.id}> إلى التذكرة بواسطة <@${interaction.user.id}>.`
      );

      await interaction.reply({
        content: `تمت إضافة <@${targetMember.id}> إلى التذكرة بواسطة <@${interaction.user.id}>.`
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

      const reason = interaction.fields.getTextInputValue('close_reason')?.trim();
      if (!reason) {
        await interaction.reply({
          content: 'كتابة سبب الإغلاق إجبارية.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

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
