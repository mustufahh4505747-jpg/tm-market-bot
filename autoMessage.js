const { EmbedBuilder } = require('discord.js');

// رابط الصورة (نظفت الرابط عشان لا ينتهي صلاحيته)
const IMAGE_URL = 'https://cdn.discordapp.com/attachments/1582609424479027200/1583933757478412388/tmmm.webp';

// ✅ رومات: صورة فقط بعد كل مسج (بدون مسح)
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

// ✅ رومات: مسح المسج + إعادة إرساله من البوت + صورة
const deleteAndResendChannels = new Set([
  '1583608410417664174',
  '1583608482140262420',
  '1583608517665755236'
]);

module.exports = (client) => {
  client.on('messageCreate', async (message) => {
    if (message.author.bot) return;

    const channelId = message.channel.id;

    // المجموعة 1: صورة فقط
    if (imageOnlyChannels.has(channelId)) {
      const embed = new EmbedBuilder().setImage(IMAGE_URL);
      await message.channel.send({ embeds: [embed] }).catch(console.error);
      return;
    }

    // المجموعة 2: مسح + إعادة إرسال من البوت + صورة
    if (deleteAndResendChannels.has(channelId)) {
      const embed = new EmbedBuilder().setImage(IMAGE_URL);

      const sendOptions = { embeds: [embed] };

      if (message.content && message.content.trim() !== '') {
        sendOptions.content = message.content;
      }

      if (message.attachments.size > 0) {
        sendOptions.files = message.attachments.map(a => a.url);
      }

      await message.channel.send(sendOptions).catch(console.error);
      await message.delete().catch(() => {});
      return;
    }
  });
};
