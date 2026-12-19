const { SlashCommandBuilder, PermissionFlagsBits } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('set-channels')
    .setDescription('تحديد رومات وإعدادات TM MARKET')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addChannelOption(o => o.setName('news').setDescription('روم الأخبار'))
    .addChannelOption(o => o.setName('tax').setDescription('روم الضرائب'))
    .addChannelOption(o => o.setName('category').setDescription('كاتيغوري التكتات'))
    .addRoleOption(o => o.setName('support').setDescription('رتبة الدعم/الإدارة')),

  async execute(interaction, client) {
    const news = interaction.options.getChannel('news');
    const tax = interaction.options.getChannel('tax');
    const category = interaction.options.getChannel('category');
    const support = interaction.options.getRole('support');

    if (news) client.settings.newsChannelId = news.id;
    if (tax) client.settings.taxChannelId = tax.id;
    if (category) client.settings.ticketCategoryId = category.id;
    if (support) client.settings.supportRoleId = support.id;

    client.saveSettings();
    await interaction.reply({ content: 'تم حفظ إعدادات سيرفر TM MARKET بنجاح.', ephemeral: true });
  }
};