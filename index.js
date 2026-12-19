const fs = require('fs');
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
  MessageFlags
} = require('discord.js');

const LOG_CHANNEL_ID = process.env.TICKET_LOG_CHANNEL_ID || '1583943883728101438';
const REQUIRED_STAFF_ROLE_ID = '1583693451700998164';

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
const openTickets = new Map();
const claimedTickets = new Map();
const lockedTickets = new Set();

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

function splitLongLine(line, maxLen = 1750) {
  if (line.length <= maxLen) return [line];
  const parts = [];
  for (let i = 0; i < line.length; i += maxLen) {
    parts.push(line.slice(i, i + maxLen));
  }
  return parts;
}

function buildTranscriptPages(messages, meta) {
  const rawLines = messages
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
    .map((m) => {
      const time = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 16);
      const content = m.content || (m.attachments?.size ? '[مرفق]' : '[Embed]');
      return `[${time}] ${m.author?.tag || 'Unknown'}: ${content}`;
    });

  const lines = (rawLines.length ? rawLines : ['لا توجد رسائل مسجلة في هذه التذكرة.']).flatMap((l) =>
    splitLongLine(l)
  );

  const chunks = [];
  let current = '';
  for (const line of lines) {
    if ((current + '\n' + line).length > 1800) {
      chunks.push(current);
      current = line;
    } else {
      current = current ? `${current}\n${line}` : line;
    }
  }
  if (current) chunks.push(current);

  return chunks.map((text, index) =>
    new EmbedBuilder()
      .setColor(0x1D6FE5)
      .setTitle(`سجل التذكرة • ${meta.sectionLabel}`)
      .setDescription(`\`\`\`text\n${text}\n\`\`\``)
      .addFields(
        { name: 'صاحب التذكرة', value: `<@${meta.ownerId}>`, inline: true },
        { name: 'أغلقها', value: `<@${meta.closedById}>`, inline: true },
        { name: 'السبب', value: meta.reason || 'بدون سبب', inline: false }
      )
      .setFooter({ text: `صفحة ${index + 1} من ${chunks.length} • TM MARKET` })
      .setTimestamp()
  );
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

async function closeAndLogTicket(interaction, reason) {
  const channel = interaction.channel;
  if (!channel || !channel.isTextBased()) {
    await interaction.reply({ content: 'تعذر الوصول إلى قناة التذكرة.', flags: MessageFlags.Ephemeral });
    return;
  }

  const topic = channel.topic || '';
  const ownerMatch = topic.match(/owner:(\d+)/);
  const sectionMatch = topic.match(/section:([a-z_]+)/);
  const keyMatch = topic.match(/key:([^|]+)/);

  if (keyMatch) {
    openTickets.delete(keyMatch[1]);
  }
  claimedTickets.delete(channel.id);
  lockedTickets.delete(channel.id);

  const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => new Map());
  const sectionKey = sectionMatch?.[1] || 'support';
  const meta = {
    ownerId: ownerMatch?.[1] || interaction.user.id,
    closedById: interaction.user.id,
    sectionLabel: SECTIONS[sectionKey]?.label || sectionKey,
    reason
  };

  const pages = buildTranscriptPages([...fetched.values()], meta);
  const transcriptId = `${Date.now()}`;
  transcripts.set(transcriptId, { pages, page: 0 });

  const logChannel = await client.channels.fetch(LOG_CHANNEL_ID).catch(() => null);
  if (logChannel?.isTextBased()) {
    const navRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`tm_log_page:${transcriptId}:prev`)
        .setLabel('السابق')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(true),
      new ButtonBuilder()
        .setCustomId(`tm_log_page:${transcriptId}:next`)
        .setLabel('التالي')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(pages.length <= 1)
    );

    await logChannel.send({
      embeds: [pages[0]],
      components: pages.length > 1 ? [navRow] : []
    });
  }

  await interaction.reply({ content: 'سيتم إغلاق التذكرة وإرسال السجل...' });
  setTimeout(() => channel.delete().catch(() => {}), 2000);
}

client.on('channelDelete', (channel) => {
  claimedTickets.delete(channel.id);
  lockedTickets.delete(channel.id);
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
      const userPart = sanitizeChannelName(interaction.user.username, 'عضو');
      const channelName = sanitizeChannelName(`${section.prefix}-${userPart}`, section.prefix);
      const topic = `owner:${interaction.user.id}|section:${choice}|key:${userKey}`;
      const staffRoleIds = getStaffRoleIds();

      const overwrites = [
        { id: interaction.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
        {
          id: interaction.user.id,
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

      const ticketChannel = await interaction.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        parent: parentId,
        topic,
        permissionOverwrites: overwrites
      });

      if (section.isOrder) {
        openTickets.set(userKey, ticketChannel.id);
      }

      const staffMentions = staffRoleIds.length
        ? staffRoleIds.map((id) => `<@&${id}>`).join(' ')
        : '';

      const description = [
        `مرحباً <@${interaction.user.id}> في قسم **${section.label}**.`,
        section.intro,
        '',
        '**لإتمام طلبك بدقة، يُرجى تزويدنا بالبيانات التالية:**',
        ...section.fields,
        '',
        'تنويه تنظيمي: يُرجى عدم منشن الإدارة أو البائعين داخل التذكرة؛ تم إشعار الفريق المختص وسيتم خدمتك فوراً.'
      ].join('\n');

      const ticketEmbed = new EmbedBuilder()
        .setColor(0x1D6FE5)
        .setTitle(`مرحباً بك في ${channelName}`)
        .setDescription(description)
        .addFields(
          { name: 'صاحب التذكرة', value: `<@${interaction.user.id}>`, inline: true },
          { name: 'القسم', value: section.label, inline: true },
          { name: 'الحالة', value: 'مفتوحة 🟢', inline: true },
          { name: 'المستلم', value: 'لم يتم الاستلام', inline: true }
        )
        .setFooter({ text: 'نظام التذاكر • TM MARKET' })
        .setTimestamp();

      await ticketChannel.send({
        content: `<@${interaction.user.id}> ${staffMentions}`.trim(),
        embeds: [ticketEmbed],
        components: [buildTicketActionRow(ticketChannel.id)]
      });

      await interaction.reply({
        content: `تم فتح التذكرة: <#${ticketChannel.id}>`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (interaction.isButton()) {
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
          await updateTicketStatusEmbed(interaction.message, interaction.channel.id);
          await interaction.reply({ content: `تم فتح التذكرة بواسطة <@${interaction.user.id}>.` });
        } else {
          lockedTickets.add(interaction.channel.id);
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
        return;
      }

      if (interaction.customId.startsWith('tm_log_page:')) {
        const [, transcriptId, dir] = interaction.customId.split(':');
        const entry = transcripts.get(transcriptId);
        if (!entry) {
          await interaction.reply({ content: 'انتهت صلاحية هذا السجل.', flags: MessageFlags.Ephemeral });
          return;
        }

        entry.page =
          dir === 'prev'
            ? Math.max(0, entry.page - 1)
            : Math.min(entry.pages.length - 1, entry.page + 1);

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
            .setDisabled(entry.page >= entry.pages.length - 1)
        );

        await interaction.update({ embeds: [entry.pages[entry.page]], components: [navRow] });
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
