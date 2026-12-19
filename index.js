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
  ButtonStyle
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

function parseAmountInput(raw) {
  const cleaned = raw.trim().toLowerCase().replace(/,/g, '');
  const match = cleaned.match(/^(\d+(?:\.\d+)?)([kmb])?$/);
  if (!match) return null;

  const num = parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;

  const multipliers = { k: 1e3, m: 1e6, b: 1e9 };
  const factor = match[2] ? multipliers[match[2]] : 1;
  return Math.round(num * factor);
}

client.on('messageCreate', async message => {
  if (message.author.bot || !message.guild) return;

  const taxChannelId = process.env.TAX_CHANNEL_ID;
  if (!taxChannelId || message.channel.id !== taxChannelId) return;

  const amount = parseAmountInput(message.content);
  if (!amount) return;

  const totalWithTax = Math.floor((amount * 20) / 19) + 1;
  const taxAmount = totalWithTax - amount;

  const embed = new EmbedBuilder()
    .setColor(0x5865F2)
    .setTitle('🧮 حاسبة ضريبة التحويل — TM MARKET')
    .addFields(
      { name: 'المبلغ المطلوب وصوله', value: `\`${amount.toLocaleString()}\``, inline: true },
      { name: 'رسوم التحويل (الضريبة)', value: `\`${taxAmount.toLocaleString()}\``, inline: true },
      { name: 'المبلغ الكامل للتحويل', value: `\`${totalWithTax.toLocaleString()}\``, inline: false }
    )
    .setFooter({ text: 'TM MARKET • Tax System' })
    .setTimestamp();

  await message.reply({ embeds: [embed] });
});

client.on('interactionCreate', async interaction => {
  if (interaction.isChatInputCommand()) {
    const command = client.commands.get(interaction.commandName);
    if (!command) return;

    try {
      await command.execute(interaction);
    } catch (err) {
      console.error(err);
      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ content: 'صار خطأ أثناء تنفيذ الأمر.', ephemeral: true });
      } else {
        await interaction.reply({ content: 'صار خطأ أثناء تنفيذ الأمر.', ephemeral: true });
      }
    }
    return;
  }

  if (interaction.isStringSelectMenu() && interaction.customId === 'tm_ticket_select') {
    const choice = interaction.values[0];
    if (choice === 'reset_menu') {
      return interaction.reply({ content: 'تم تحديث القائمة، تقدر تختار قسم آخر الآن.', ephemeral: true });
    }

    const categoryNames = {
      discord_products: 'منتجات-الديسكورد',
      subscriptions: 'الاشتراكات',
      exchange: 'الصرف',
      support: 'الدعم-الفني'
    };

    const ticketLabel = categoryNames[choice] || 'طلب';
    const channelName = `ticket-${ticketLabel}-${interaction.user.username}`.toLowerCase().slice(0, 90);

    try {
      const ticketChannel = await interaction.guild.channels.create({
        name: channelName,
        type: ChannelType.GuildText,
        permissionOverwrites: [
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
        ]
      });

      const welcomeEmbed = new EmbedBuilder()
        .setColor(0x5865F2)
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

      await interaction.reply({ content: `تم فتح تذكرتك بنجاح: ${ticketChannel}`, ephemeral: true });
    } catch (err) {
      console.error(err);
      await interaction.reply({
        content: 'تعذر فتح التذكرة، تأكد أن البوت عنده صلاحية Manage Channels.',
        ephemeral: true
      });
    }
    return;
  }

  if (interaction.isButton() && interaction.customId === 'close_ticket') {
    await interaction.reply({ content: 'سيتم إغلاق وحذف التذكرة خلال 5 ثوانٍ...' });
    setTimeout(() => {
      interaction.channel.delete().catch(() => {});
    }, 5000);
  }
});

client.login(process.env.DISCORD_TOKEN);
