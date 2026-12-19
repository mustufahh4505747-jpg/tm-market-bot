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
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ChannelType,
  PermissionsBitField,
  MessageFlags
} = require('discord.js');

const LOG_CHANNEL_ID = process.env.TICKET_LOG_CHANNEL_ID || '1583899305641508945';

const SECTIONS = {
  discord_products: { label: 'منتجات الدسكورد', prefix: 'discord', isOrder: true },
  subscriptions: { label: 'الاشتراكات', prefix: 'subs', isOrder: true },
  exchange: { label: 'للصرف', prefix: 'exchange', isOrder: true },
  support: { label: 'الدعم الفني و الاستفسار', prefix: 'support', isOrder: false }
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

// ═══════════════════════════════════════════════════════
// 🔔 نظام مراقبة الرومات (Auto Message System)
// ═══════════════════════════════════════════════════════

// رابط الصورة
const AUTO_IMAGE_URL = 'https://cdn.discordapp.com/attachments/1582609424479027200/1583933757478412388/tmmm.webp';

// رومات: صورة فقط بعد كل مسج (بدون مسح)
const imageOnlyChannels = new Set([
  '1583607964240183437',
  '1583608002420932789',
  '1583714092609441883',
  '1583608447574999142',
  '1583608558279196815',
  '1583609939572555806',
  '1583605564796043325',
  '1583605660237692978',
  '1583594936022995005'
]);

// رومات: مسح المسج + إعادة إرساله من البوت + صورة
const deleteAndResendChannels = new Set([
  '1583608410417664174',
  '1583608482140262420',
  '1583608517665755236'
]);

client.on('messageCreate', async (message) => {
  // تجاهل رسائل البوتات
  if (message.author.bot) return;

  const channelId = message.channel.id;

  // ─── المجموعة 1: صورة فقط بعد كل مسج (بدون مسح) ───
  if (imageOnlyChannels.has(channelId)) {
    const embed = new EmbedBuilder().setImage(AUTO_IMAGE_URL);
    await message.channel.send({ embeds: [embed] }).catch(console.error);
    return;
  }

  // ─── المجموعة 2: مسح + إعادة إرسال من البوت + صورة ───
  if (deleteAndResendChannels.has(channelId)) {
    const embed = new EmbedBuilder().setImage(AUTO_IMAGE_URL);

    const sendOptions = { embeds: [embed] };

    // الحفاظ على النص (بما فيه المنشنات)
    if (message.content && message.content.trim() !== '') {
      sendOptions.content = message.content;
    }

    // الحفاظ على المرفقات (صور/ملفات)
    if (message.attachments.size > 0) {
      sendOptions.files = message.attachments.map(a => a.url);
    }

    // إرسال الرسالة من البوت
    await message.channel.send(sendOptions).catch(console.error);

    // مسح رسالة العضو الأصلية
    await message.delete().catch(() => {});
    return;
  }
});

// ═══════════════════════════════════════════════════════
// 📂 تحميل الأوامر
// ═══════════════════════════════════════════════════════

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

function sanitizeChannelPart(input) {
  return String(input || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06ff_-]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 20) || 'user';
}

function isStaff(member) {
  if (!member) return false;
  if (member.permissions?.has(PermissionsBitField.Flags.Administrator)) return true;
  if (member.permissions?.has(PermissionsBitField.Flags.ManageChannels)) return true;

  const staffRoleIds = (process.env.STAFF_ROLE_IDS || '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean);

  return staffRoleIds.some((roleId) => member.roles?.cache?.has(roleId));
}

function buildTranscriptPages(channel, messages, meta) {
  const lines = messages
    .sort((a, b) => a.createdTimestamp - b.createdTimestamp)
    .map((m) => {
      const time = new Date(m.createdTimestamp).toISOString().replace('T', ' ').slice(0, 16);
      const content = m.content || (m.attachments.size ? '[مرفق]' : '[Embed]');
      return `[${time}] ${m.author?.tag || 'Unknown'}: ${content}`;
    });

  const chunks = [];
  let current = '';
  for (const line of lines.length ? lines : ['لا توجد رسائل مسجلة في هذه التذكرة.']) {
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
        { name: 'العضو', value: `<@${meta.ownerId}>`, inline: true },
        { name: 'أغلقها', value: `<@${meta.closedById}>`, inline: true },
        { name: 'السبب', value: meta.reason || 'بدون سبب', inline: false }
      )
      .setFooter({ text: `صفحة ${index + 1} من ${chunks.length} • TM MARKET` })
      .setTimestamp()
  );
}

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
        await interaction.reply({
          content: `لديك تذكرة مفتوحة بالفعل في هذا القسم: <#${existingChannelId}>`,
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const parentId = process.env.TICKET_CATEGORY_ID || interaction.channel.parentId || null;
      const channelName = `${section.prefix}-${sanitizeChannelPart(interaction.user.username)}`;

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

      const staffRoleIds = (process.env.STAFF_ROLE_IDS || '')
        .split(',')
        .map((id) => id.trim())
        .filter(Boolean);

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
        permissionOverwrites: overwrites
      });

      if (section.isOrder) {
        openTickets.set(userKey, ticketChannel.id);
      }
      ticketChannel.topic = `owner:${interaction.user.id}|section:${choice}|key:${userKey}`;

      const ticketEmbed = new EmbedBuilder()
        .setColor(0x1D6FE5)
        .setTitle(`تذكرة جديدة • ${section.label}`)
        .setDescription(`مرحباً <@${interaction.user.id}>، تم فتح تذكرتك وسيقوم فريق **TM MARKET** بالرد عليك قريباً.`)
        .setTimestamp();

      const actionRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('tm_claim_ticket')
          .setLabel('استلام التذكرة')
          .setStyle(ButtonStyle.Secondary),
        new ButtonBuilder()
          .setCustomId('tm_close_ticket_modal')
          .setLabel('إغلاق التذكرة')
          .setStyle(ButtonStyle.Danger)
      );

      await ticketChannel.send({
        content: `<@${interaction.user.id}>`,
        embeds: [ticketEmbed],
        components: [actionRow]
      });

      await interaction.reply({
        content: `تم فتح التذكرة: <#${ticketChannel.id}>`,
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    if (interaction.isButton()) {
      if (interaction.customId === 'tm_claim_ticket') {
        if (!isStaff(interaction.member)) {
          await interaction.reply({
            content: 'استلام التذكرة مخصص للإدارة والبائعين فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }
        await interaction.reply({ content: `تم استلام التذكرة بواسطة <@${interaction.user.id}>.` });
        return;
      }

      if (interaction.customId === 'tm_close_ticket_modal') {
        if (!isStaff(interaction.member)) {
          await interaction.reply({
            content: 'إغلاق التذكرة مخصص للإدارة والبائعين فقط.',
            flags: MessageFlags.Ephemeral
          });
          return;
        }

        const modal = new ModalBuilder()
          .setCustomId('tm_close_ticket_submit')
          .setTitle('إغلاق التذكرة');

        const reasonInput = new TextInputBuilder()
          .setCustomId('close_reason')
          .setLabel('سبب الإغلاق (اختياري)')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setPlaceholder('اكتب السبب ثم اضغط Enter');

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

        entry.page = dir === 'prev' ? Math.max(0, entry.page - 1) : Math.min(entry.pages.length - 1, entry.page + 1);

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

    if (interaction.isModalSubmit() && interaction.customId === 'tm_close_ticket_submit') {
      if (!isStaff(interaction.member)) {
        await interaction.reply({
          content: 'إغلاق التذكرة مخصص للإدارة والبائعين فقط.',
          flags: MessageFlags.Ephemeral
        });
        return;
      }

      const reason = interaction.fields.getTextInputValue('close_reason')?.trim() || 'بدون سبب';
      const channel = interaction.channel;
      const topic = channel?.topic || '';
      const ownerMatch = topic.match(/owner:(\d+)/);
      const sectionMatch = topic.match(/section:([a-z_]+)/);
      const keyMatch = topic.match(/key:([^|]+)/);

      if (keyMatch) {
        openTickets.delete(keyMatch[1]);
      }

      const fetched = await channel.messages.fetch({ limit: 100 }).catch(() => new Map());
      const sectionKey = sectionMatch?.[1] || 'support';
      const meta = {
        ownerId: ownerMatch?.[1] || interaction.user.id,
        closedById: interaction.user.id,
        sectionLabel: SECTIONS[sectionKey]?.label || sectionKey,
        reason
      };

      const pages = buildTranscriptPages(channel, [...fetched.values()], meta);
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

      await interaction.reply({ content: 'سيتم إغلاق التذكرة وحفظ السجل...' });
      setTimeout(() => channel.delete().catch(() => {}), 2000);
    }
  } catch (err) {
    console.error('Interaction error:', err);
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: 'حدث خطأ أثناء تنفيذ العملية.', flags: MessageFlags.Ephemeral }).catch(() => {});
    }
  }
});

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('Missing DISCORD_TOKEN environment variable.');
  process.exit(1);
}

client.login(token);
