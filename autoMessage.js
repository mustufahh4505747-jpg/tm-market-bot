const { Client, GatewayIntentBits } = require('discord.js');
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// ✅ أضف هذا السطر هنا (قبل login)
require('./autoMessage')(client);

client.once('ready', () => {
  console.log(`البوت شغال: ${client.user.tag}`);
});

client.login('TOKEN_HERE');
