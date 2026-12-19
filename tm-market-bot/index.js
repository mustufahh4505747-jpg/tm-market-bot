const fs = require('fs');
const path = require('path');
const {
  Client,
  Collection,
  GatewayIntentBits,
  Partials,
  EmbedBuilder,
  ChannelType,
  PermissionsBitField,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  REST,
  Routes
} = require('discord.js');

const TOKEN = process.env.DISCORD_TOKEN;
const CLIENT_ID = process.env.CLIENT_ID;
const DATA_DIR = fs.existsSync('/app/data') ? '/app/data' : __dirname;
const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');

function loadSettings() {
  if (!fs.existsSync(SETTINGS_PATH)) {
    const initial = {
      newsChannelId: '',
      taxChannelId: '',
      ticketCategoryId: '',
      supportRoleId: ''
    };
    fs.writeFileSync(SETTINGS_PATH, JSON.stringify(initial, null, 2));
    return initial;
  }
  return JSON.parse(fs.readFileSync(SETTINGS_PATH, 'utf8'));
}

function saveSettings(data) {
  fs.writeFileSync(SETTINGS_PATH, JSON.stringify(data, null, 2));
}

function parseAmount(input) {
  const cleaned = String(input).trim().toLowerCase().replace(/[,٬\s]/g, '');
  const match = cleaned.match(/^(\d+(?:\.\d+)?)([km])?$/);
  if (!match) return null;
  const num = parseFloat(match[1]);
  const suffix = match[2];
  const multiplier = suffix === 'k' ? 1000 : suffix === 'm' ? 1000000 : 1;
  const value = Math.round(num * multiplier);
  return value > 0 ? value : null;
}

function calcProBotTax(amount) {
  const totalToSend = Math.ceil(amount / 0.95);
  const tax = totalToSend - amount;
  return { amount, tax, totalToSend };
}

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ],
  partials: [Partials.Channel]
});

client.commands = new Collection();
client.settings = loadSettings();
client.saveSettings = () => saveSettings(client.settings);

const commandsPath = path.join(__dirname, 'commands');
const commandFiles = fs.readdirSync(commandsPath).filter(f => f.endsWith('.js'));
const commandsJson = [];

for (const file of commandFiles) {
  const cmd = require(path.join(commandsPath, file));
  client.commands.set(cmd.data.name, cmd);
  commandsJson.push(cmd.data.toJSON());
}

async function deployCommands() {
  const rest = new REST({ version: '10' }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(CLIENT_ID), { body: commandsJson });
}

client.once('ready', async () => {
  console.log(`TM MARKET Bot online: ${client.user.tag}`);
  await deployCommands();
});

client.on('messageCreate', async (message) => {
  if (message.author.bot || !message.guild) return;
  const s = client.settings;

  if (s.newsChannelId && message.channel.id === s.newsChannelId) {
    const content = message.content;
    const attachments = [...message.attachments.values()];
    await message.delete().catch(() => null);

    const embed = new EmbedBuilder()
      .setTitle('📢 أخبار TM MARKET')
      .setDescription(content || '*مرفق بدون نص*')
      .setColor(0x2b2d31)
      .setFooter({ text: `بواسطة ${message.author.tag}` })
      .setTimestamp();

    if (attachments.length > 0) embed.setImage(attachments[0].url);
    await message.channel.send({ embeds: [embed] });
    return;
  }

  if (s.taxChannelId && message.channel.id === s.taxChannelId) {
    const amount = parseAmount(message.content);
    if (!amount) return;

    const { tax, totalToSend } = calcProBotTax(amount);
    const embed = new EmbedBuilder()
      .setTitle('💳 ضريبة ProBot — TM MARKET')
      .setColor(0x5865f2)
      .addFields(
        { name: 'المطلوب وصوله', value: `\`${amount.toLocaleString()}\``, inline: true },
        { name: 'الضريبة', value: `\`${tax.toLocaleString()}\``, inline: true },
        { name: 'انسخ وأرسل', value: `\`${totalToSend}\``, inline: false }
      );

    await message.reply({ embeds: [embed] });
  }
});

client.on('interactionCreate', async (interaction) => {
  if (interaction.isChatInputCommand()) {
    const command = client.commands.get(interaction.commandName);
    if (!command) return;
    await command.execute(interaction, client, { calcProBotTax, parseAmount });
    return;
  }

  if (interaction.isButton()) {
    const s = client.settings;

    if (interaction.customId === 'create_ticket') {
      const ticketChannel = await interaction.guild.channels.create({
        name: `ticket-${interaction.user.username}`.slice(0, 90),
        type: ChannelType.GuildText,
        parent: s.ticketCategoryId || null,
        permissionOverwrites: [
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
          ...(s.supportRoleId
            ? [{
                id: s.supportRoleId,
                allow: [
                  PermissionsBitField.Flags.ViewChannel,
                  PermissionsBitField.Flags.SendMessages,
                  PermissionsBitField.Flags.ReadMessageHistory
                ]
              }]
            : [])
        ]
      });

      const closeRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('close_ticket')
          .setLabel('إغلاق التكت')
          .setStyle(ButtonStyle.Danger)
      );

      await ticketChannel.send({
        content: `<@${interaction.user.id}> ${s.supportRoleId ? `<@&${s.supportRoleId}>` : ''}`,
        embeds: [
          new EmbedBuilder()
            .setTitle('🎫 تكت جديد — TM MARKET')
            .setDescription('اكتب تفاصيل طلبك وسيقوم فريق الدعم بالرد عليك.')
            .setColor(0x3498db)
        ],
        components: [closeRow]
      });

      await interaction.reply({ content: `تم فتح التكت: ${ticketChannel}`, ephemeral: true });
    }

    if (interaction.customId === 'close_ticket') {
      await interaction.reply({ content: 'سيتم إغلاق التكت خلال 3 ثوانٍ...' });
      setTimeout(() => interaction.channel.delete().catch(() => null), 3000);
    }
  }
});

client.login(TOKEN);