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

client.once('clientReady', async () => {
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

function parseAmountInput(raw) {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/,/g, '');
  if (cleaned.length > 32) return null;

  const match = cleaned.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!match) return null;

  const num = Number(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;

  const multipliers = { k: 1_000, m: 1_000_000, b: 1_000_000_000 };
  const factor = match[2] ? multipliers[match[2]] : 1;
  const total = num * factor;

  if (!Number.isSafeInteger(Math.round(total)) && total > Number.MAX_SAFE_INTEGER) {
    return null;
  }
  return Math.round(total);
}

// حساب ضريبة ProBot الحقيقية (المبلغ مع الرسوم بحيث يغطي ضريبة 5% عند التحويل)
function calculateProBotTax(amount) {
  const amt = BigInt(amount);
  const total = (amt * 20n + 18n) / 19n; // يعادل Math.ceil((amount * 20) / 19) بدقة كاملة
  return total.toString();
}

client.on('messageCreate', async message => {
  if (message.author.bot || !message.guild) return;

  const taxChannelId = process.env.TAX_CHANNEL_ID;
  if (!taxChannelId || message.channel.id !== taxChannelId) return;

  const amount = parseAmountInput(message.content);
  if (!amount) return;

  const totalWithTax = calculateProBotTax(amount);

  await message.reply({
    content: `💰 Your Tax: ${totalWithTax}`,
    allowedMentions: { repliedUser: false }
  }).catch(err => console.error('Tax reply error:', err));
});

client.on('interactionCreate', async interaction => {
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

  if (interaction.isStringSelectMenu() && interaction.customId === 'tm_ticket_select') {
    const choice = interaction.values[0];
    if (choice === 'reset_menu') {
      return interaction.reply({
        content: 'تم تحديث القائمة، تقدر تختار قسم آخر الآن.',
        flags: MessageFlags.Ephemeral
      });
    }

    const categoryNames = {
      discord_products: 'منتجات-الديسكورد',
      subscriptions: 'الاشتراكات',
      exchange: 'الصرف',
      support: 'الدعم-الفني'
    };

    const ticketLabel = categoryNames[choice] || 'طلب';
    const safeUser = interaction.user.username.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20) || 'user';
    const channelName = `ticket-${ticketLabel}-${safeUser}`.toLowerCase().slice(0, 95);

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

    if (process.env.STAFF_ROLE_ID) {
      permissionOverwrites.push({
        id: process.env.STAFF_ROLE_ID,
        allow: [
          PermissionFlagsBits.ViewChannel,
          PermissionFlagsBits.SendMessages,
          PermissionFlagsBits.ReadMessageHistory,
          PermissionFlagsBits.ManageChannels
        ]
      });
    }

    try {
      const ticketChannel = await interaction.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        parent: process.env.TICKET_CATEGORY_ID || undefined,
        permissionOverwrites
      });

      const welcomeEmbed = new EmbedBuilder()
        .setColor(0x2563EB)
        .setTitle(`🎫 تذكرة جديدة — ${ticketLabel.replace(/-/g, ' ')}`)
        .setDescription(
          `أهلاً بك ${interaction.user} في **TM MARKET**!\n\n` +
          `• يرجى كتابة تفاصيل طلبك أو استفسارك بوضوح.\n` +
          `• سيتواصل معك فريق العمل في أقرب وقت ممكن.\n` +
          `• لإغلاق التذكرة بعد الانتهاء، اضغط على الزر بالأسفل.`
        )
        .setFooter({ text: 'TM MARKET • Tickets' })
        .setTimestamp();

      const closeRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('close_ticket')
          .setLabel('إغلاق التذكرة')
          .setStyle(ButtonStyle.Danger)
          .setEmoji('🔒')
      );

      await ticketChannel.send({
        content: `${interaction.user}`,
        embeds: [welcomeEmbed],
        components: [closeRow]
      });

      await interaction.reply({
        content: `تم فتح تذكرتك بنجاح: ${ticketChannel}`,
        flags: MessageFlags.Ephemeral
      });
    } catch (err) {
      console.error(err);
      await interaction.reply({
        content: 'تعذر فتح التذكرة، تأكد أن البوت عنده صلاحية Manage Channels.',
        flags: MessageFlags.Ephemeral
      });
    }
    return;
  }

  if (interaction.isButton() && interaction.customId === 'close_ticket') {
    const channel = interaction.channel;
    if (!channel || !channel.deletable) {
      return interaction.reply({
        content: 'ما أقدر أحذف هذا الروم، تأكد من صلاحيات البوت.',
        flags: MessageFlags.Ephemeral
      });
    }

    await interaction.reply({ content: 'سيتم إغلاق وحذف التذكرة خلال 5 ثوانٍ...' });
    setTimeout(() => {
      channel.delete().catch(() => {});
    }, 5000);
  }
});

client.login(process.env.DISCORD_TOKEN);
