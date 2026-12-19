const { SlashCommandBuilder, PermissionFlagsBits, ChannelType } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('set-channels')
    .setDescription('تحديد روم الأخبار لإعادة نشر رسائله كـ Embed')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption(option =>
      option
        .setName('news_channel')
        .setDescription('الروم المصدر للأخبار')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true)
    )
    .addChannelOption(option =>
      option
        .setName('target_channel')
        .setDescription('الروم الذي ستُعاد فيه الرسائل كـ Embed')
        .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
        .setRequired(true)
    ),
  async execute(interaction) {
    const newsChannel = interaction.options.getChannel('news_channel');
    const targetChannel = interaction.options.getChannel('target_channel');

    await interaction.reply({
      content: `تم تحديد إعدادات الأخبار:\n• المصدر: ${newsChannel}\n• الوجهة (Embed): ${targetChannel}\nملاحظة: اربط هذه المعرفات في التخزين الدائم أو متغيرات البيئة لتفعيل إعادة النشر التلقائي بعد إعادة التشغيل.`,
      ephemeral: true
    });
  }
};
