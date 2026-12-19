const fs = require('fs');
const path = require('path');
const {
  Client,
  Collection,
  GatewayIntentBits,
  REST,
  Routes,
  EmbedBuilder,
  ChannelType,
  PermissionFlagsBits,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require('discord.js');

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

client.commands = new Collection();
const commandsPath = path.join(__dirname, 'commands');
const commandFiles = fs.existsSync(commandsPath)
  ? fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'))
  : [];

const commandsData = [];
for (const file of commandFiles) {
  const command = require(path.join(commandsPath, file));
  if (command?.data && command?.execute) {
    client.commands.set(command.data.name, command);
    commandsData.push(command.data.toJSON());
  }
}

// تخزين مؤقت لمعرف المستلم لكل روم تذكرة
const claimedTickets = new Map();

client.once('ready', async () => {
  console.log(`TM MARKET Bot online as ${client.user.tag}`);

  const token = process.env.DISCORD_TOKEN;
  const clientId = process.env.CLIENT_ID;
  if (token && clientId && commandsData.length > 0) {
    try {
      const rest = new REST({ version: '10' }).setToken(token);
      await rest.put(Routes.applicationCommands(clientId), { body: commandsData });
      console.log('Slash commands registered.');
    } catch (err) {
      console.error('Failed to register commands:', err);
    }
  }
});

function parseAmountToBigInt(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/,/g, '');
  if (!cleaned || cleaned.length > 32) return null;

  const match = cleaned.match(/^(\d+)(?:\.(\d+))?([kmb])?$/);
  if (!match) return null;

  const intPart = match[1];
  const fracPart = match[2] || '';
  const suffix = match[3] || '';

  const suffixExp = suffix === 'k' ? 3 : suffix === 'm' ? 6 : suffix === 'b' ? 9 : 0;
  const scale = fracPart.length;

  if (suffixExp >= scale) {
    const combined = BigInt(intPart + fracPart);
    const factor = 10n ** BigInt(suffixExp - scale);
    const result = combined * factor;
    return result > 0n ? result : null;
  }

  const combined = BigInt(intPart + fracPart.slice(0, suffixExp));
  return combined > 0n ? combined : null;
}

function calculateProBotTax(amountBigInt) {
  const total = (amountBigInt * 20n + 18n) / 19n;
  return total.toString();
}

async function resolveSellerRole(guild) {
  if (!guild) return null;
  const envRoleId = process.env.SELLER_ROLE_ID || process.env.STAFF_ROLE_ID;
  if (envRoleId) {
    const role = guild.roles.cache.get(envRoleId) || await guild.roles.fetch(envRoleId).catch(() => null);
    if (role) return role;
  }
  await guild.roles.fetch().catch(() => null);
  return guild.roles.cache.find(r => r.name.trim().toLowerCase() === 'seller') || null;
}

function isSellerOrAdmin(interaction, sellerRole) {
  if (!interaction.member) return false;
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return true;
  if (!sellerRole) return false;
  const roles = interaction.member.roles;
  if (!roles) return false;
  if (Array.isArray(roles)) return roles.includes(sellerRole.id);
  return roles.cache?.has(sellerRole.id) || false;
}

function buildTicketControls(claimedById = null, disabledAll = false) {
  const claimBtn = new ButtonBuilder()
    .setCustomId('claim_ticket')
    .setLabel('استلام التذكرة')
    .setStyle(ButtonStyle.Success)
    .setEmoji('✅')
    .setDisabled(disabledAll || Boolean(claimedById));

  const unclaimBtn = new ButtonBuilder()
    .setCustomId('unclaim_ticket')
    .setLabel('إلغاء الاستلام')
    .setStyle(ButtonStyle.Secondary)
    .setEmoji('↩️')
    .setDisabled(disabledAll || !claimedById);

  const renameBtn = new ButtonBuilder()
    .setCustomId('rename_ticket')
    .setLabel('تغيير الاسم')
    .setStyle(ButtonStyle.Primary)
    .setEmoji('✏️')
    .setDisabled(disabledAll);

  const closeBtn = new ButtonBuilder()
    .setCustomId('close_ticket')
    .setLabel('إغلاق التذكرة')
    .setStyle(ButtonStyle.Danger)
    .setEmoji('🔒')
    .setDisabled(disabledAll);

  return new ActionRowBuilder().addComponents(claimBtn, unclaimBtn, renameBtn, closeBtn);
}

function sanitizeChannelName(raw, fallback = 'ticket') {
  const ascii = raw
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return (ascii || fallback).slice(0, 95);
}

async function createTicketChannel(interaction, label, targetRoleMode = 'seller') {
  const safeUser = sanitizeChannelName(interaction.user.username, 'user').slice(0, 20);
  const channelName = sanitizeChannelName(`ticket-${label}-${safeUser}`, 'ticket');

  const sellerRole = await resolveSellerRole(interaction.guild);
  const adminRoleId = process.env.STAFF_ROLE_ID || process.env.ADMIN_ROLE_ID;

  const permissionOverwrites = [
    { id: interaction.guild.id, deny: [PermissionFlagsBits.ViewChannel] },
    {
      id: interaction.user.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.AttachFiles
      ]
    }
  ];

  const activeRole = targetRoleMode === 'seller'
    ? sellerRole
    : (adminRoleId ? { id: adminRoleId } : sellerRole);

  if (activeRole?.id) {
    permissionOverwrites.push({
      id: activeRole.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.ReadMessageHistory,
        PermissionFlagsBits.ManageChannels
      ]
    });
  }

  const ticketChannel = await interaction.guild.channels.create({
    name: channelName,
    type: ChannelType.GuildText,
    parent: process.env.TICKET_CATEGORY_ID || undefined,
    permissionOverwrites
  });

  const mentionTarget = activeRole?.id ? `<@&${activeRole.id}>` : '';
  const welcomeEmbed = new EmbedBuilder()
    .setColor(0x2B2D31)
    .setTitle(`🎫 تذكرة جديدة — ${label.replace(/-/g, ' ')}`)
    .setDescription(
      `أهلاً بك ${interaction.user} في **TM MARKET**!\n\n` +
      `• الحالة: **بانتظار الاستلام**\n` +
      `• يرجى كتابة تفاصيل طلبك أو استفسارك بوضوح.\n` +
      `• أزرار التحكم بالأسفل مخصصة لرتبة **Seller** / الإدارة.`
    )
    .setFooter({ text: 'TM MARKET • Tickets' })
    .setTimestamp();

  await ticketChannel.send({
    content: mentionTarget ? `${interaction.user} ${mentionTarget}` : `${interaction.user}`,
    embeds: [welcomeEmbed],
    components: [buildTicketControls(null, false)]
  });

  return ticketChannel;
}

client.on('messageCreate', async message => {
  if (message.author.bot || !message.guild) return;

  const taxChannelId = process.env.TAX_CHANNEL_ID;
  if (!taxChannelId || message.channel.id !== taxChannelId) return;

  const amount = parseAmountToBigInt(message.content);
  if (!amount) return;

  const totalWithTax = calculateProBotTax(amount);

  await message.reply({
    content: `> your tax \`${totalWithTax}\``,
    allowedMentions: { repliedUser: false }
  }).catch(err => console.error('Tax reply error:', err));
});

client.on('interactionCreate', async interaction => {
  if (!interaction.guild) return;

  if (interaction.isChatInputCommand()) {
    const command = client.commands.get(interaction.commandName);
    if (!command) return;

    try {
      await command.execute(interaction);
    } catch (err) {
      console.error(err);
      const payload = { content: 'صار خطأ أثناء تنفيذ الأمر.', flags: MessageFlags.Ephemeral };
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp(payload).catch(() => {});
      } else {
        await interaction.reply(payload).catch(() => {});
      }
    }
    return;
  }

  if (interaction.isButton() && interaction.customId === 'open_admin_ticket') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
    try {
      const ticketChannel = await createTicketChannel(interaction, 'admin', 'admin');
      await interaction.editReply({ content: `تم فتح تذكرتك للإدارة: ${ticketChannel}` });
    } catch (err) {
      console.error(err);
      await interaction.editReply({
        content: 'تعذر فتح التذكرة، تأكد أن البوت عنده صلاحية Manage Channels.'
      }).catch(() => {});
    }
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'tm_ticket_select') {
    const choice = interaction.values[0];
    if (choice === 'reset_menu') {
      return interaction.reply({
        content: 'تم تحديث القائمة، تقدر تختار قسم آخر الآن.',
        flags: MessageFlags.Ephemeral
      });
    }

    const categoryNames = {
      discord_products: 'discord-products',
      subscriptions: 'subscriptions',
      exchange: 'exchange',
      support: 'support'
    };

    await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
    try {
      const ticketChannel = await createTicketChannel(interaction, categoryNames[choice] || 'order', 'seller');
      await interaction.editReply({ content: `تم فتح تذكرتك بنجاح: ${ticketChannel}` });
    } catch (err) {
      console.error(err);
      await interaction.editReply({
        content: 'تعذر فتح التذكرة، تأكد أن البوت عنده صلاحية Manage Channels.'
      }).catch(() => {});
    }
    return;
  }

  if (interaction.isButton() && interaction.customId === 'claim_ticket') {
    const sellerRole = await resolveSellerRole(interaction.guild);
    if (!isSellerOrAdmin(interaction, sellerRole)) {
      return interaction.reply({
        content: 'هذا الزر مخصص لرتبة **Seller** أو الإدارة فقط.',
        flags: MessageFlags.Ephemeral
      });
    }

    const currentClaimer = claimedTickets.get(interaction.channel.id);
    if (currentClaimer) {
      return interaction.reply({
        content: `التذكرة مستلمة بالفعل بواسطة <@${currentClaimer}>.`,
        flags: MessageFlags.Ephemeral
      });
    }

    claimedTickets.set(interaction.channel.id, interaction.user.id);

    const oldEmbed = interaction.message.embeds[0];
    const updatedEmbed = EmbedBuilder.from(oldEmbed || new EmbedBuilder())
      .setDescription(
        `تم استلام التذكرة بواسطة ${interaction.user} (**Seller**).\n\n` +
        `• الحالة: **مستلمة**\n` +
        `• لإلغاء الاستلام أو تغيير الاسم أو الإغلاق استخدم الأزرار بالأسفل.`
      );

    await interaction.message.edit({
      embeds: [updatedEmbed],
      components: [buildTicketControls(interaction.user.id, false)]
    }).catch(() => {});

    return interaction.reply({ content: `تم استلام التذكرة بواسطة ${interaction.user}.` });
  }

  if (interaction.isButton() && interaction.customId === 'unclaim_ticket') {
    const sellerRole = await resolveSellerRole(interaction.guild);
    if (!isSellerOrAdmin(interaction, sellerRole)) {
      return interaction.reply({
        content: 'هذا الزر مخصص لرتبة **Seller** أو الإدارة فقط.',
        flags: MessageFlags.Ephemeral
      });
    }

    const currentClaimer = claimedTickets.get(interaction.channel.id);
    if (!currentClaimer) {
      return interaction.reply({ content: 'التذكرة غير مستلمة حالياً.', flags: MessageFlags.Ephemeral });
    }

    const isAdmin = interaction.memberPermissions?.has(PermissionFlagsBits.Administrator);
    if (currentClaimer !== interaction.user.id && !isAdmin) {
      return interaction.reply({
        content: `فقط المستلم <@${currentClaimer}> أو الإدارة يقدرون يلغون الاستلام.`,
        flags: MessageFlags.Ephemeral
      });
    }

    claimedTickets.delete(interaction.channel.id);

    const oldEmbed = interaction.message.embeds[0];
    const updatedEmbed = EmbedBuilder.from(oldEmbed || new EmbedBuilder())
      .setDescription(
        `تم إلغاء استلام التذكرة وعادت متاحة لرتبة **Seller**.\n\n` +
        `• الحالة: **بانتظار الاستلام**\n` +
        `• اضغط على **استلام التذكرة** لبدء الخدمة.`
      );

    await interaction.message.edit({
      embeds: [updatedEmbed],
      components: [buildTicketControls(null, false)]
    }).catch(() => {});

    return interaction.reply({ content: `تم إلغاء استلام التذكرة بواسطة ${interaction.user}.` });
  }

  if (interaction.isButton() && interaction.customId === 'rename_ticket') {
    const sellerRole = await resolveSellerRole(interaction.guild);
    if (!isSellerOrAdmin(interaction, sellerRole)) {
      return interaction.reply({
        content: 'هذا الزر مخصص لرتبة **Seller** أو الإدارة فقط.',
        flags: MessageFlags.Ephemeral
      });
    }

    const modal = new ModalBuilder()
      .setCustomId('rename_ticket_modal')
      .setTitle('تغيير اسم التذكرة');

    const input = new TextInputBuilder()
      .setCustomId('new_ticket_name')
      .setLabel('الاسم الجديد للتذكرة (إنجليزي/أرقام)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('مثال: nitro-order-ahmed')
      .setRequired(true)
      .setMaxLength(90);

    modal.addComponents(new ActionRowBuilder().addComponents(input));
    return interaction.showModal(modal);
  }

  if (interaction.isModalSubmit() && interaction.customId === 'rename_ticket_modal') {
    const sellerRole = await resolveSellerRole(interaction.guild);
    if (!isSellerOrAdmin(interaction, sellerRole)) {
      return interaction.reply({
        content: 'هذا الإجراء مخصص لرتبة **Seller** أو الإدارة فقط.',
        flags: MessageFlags.Ephemeral
      });
    }

    const rawName = interaction.fields.getTextInputValue('new_ticket_name');
    const cleanName = sanitizeChannelName(rawName, '');
    if (!cleanName) {
      return interaction.reply({
        content: 'الاسم غير صالح، استخدم أحرف إنجليزية وأرقام أو شرطة (-).',
        flags: MessageFlags.Ephemeral
      });
    }

    try {
      await interaction.channel.setName(cleanName);
      return interaction.reply({ content: `تم تغيير اسم التذكرة إلى \`${cleanName}\`.` });
    } catch (err) {
      console.error(err);
      return interaction.reply({
        content: 'تعذر تغيير اسم الروم، تأكد من صلاحية Manage Channels.',
        flags: MessageFlags.Ephemeral
      });
    }
  }

  if (interaction.isButton() && interaction.customId === 'close_ticket') {
    const sellerRole = await resolveSellerRole(interaction.guild);
    if (!isSellerOrAdmin(interaction, sellerRole)) {
      return interaction.reply({
        content: 'إغلاق التذكرة مخصص لرتبة **Seller** أو الإدارة فقط.',
        flags: MessageFlags.Ephemeral
      });
    }

    const channel = interaction.channel;
    if (!channel || !channel.deletable) {
      return interaction.reply({
        content: 'ما أقدر أحذف هذا الروم، تأكد من صلاحيات البوت.',
        flags: MessageFlags.Ephemeral
      });
    }

    const currentClaimer = claimedTickets.get(channel.id) || null;
    claimedTickets.delete(channel.id);

    await interaction.message.edit({
      components: [buildTicketControls(currentClaimer, true)]
    }).catch(() => {});

    await interaction.reply({ content: 'سيتم إغلاق وحذف التذكرة خلال 5 ثوانٍ...' });
    setTimeout(() => {
      channel.delete().catch(() => {});
    }, 5000);
  }
});

client.login(process.env.DISCORD_TOKEN);
