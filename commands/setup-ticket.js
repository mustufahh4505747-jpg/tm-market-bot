const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('ticket-admin')
    .setDescription('إرسال لوحة تذكرة إدارة السيرفر في روم التكت')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0x2B2D31)
      .setAuthor({ name: 'TM MARKET • الإدارة والدعم' })
      .setTitle('🎫 نظام التذاكر — TM MARKET')
      .setDescription(
        'مرحبًا بك في مركز التذاكر الرسمي لإدارة **TM MARKET**.\n' +
        'اضغط على الزر بالأسفل لفتح تذكرة خاصة تذهب مباشرة إلى الإدارة.\n\n' +
        '• **الطلبات والخدمات:** اكتب تفاصيل طلبك أو الميزانية بوضوح.\n' +
        '• **الشكاوى والاستفسارات:** أرفق أي صور أو إثباتات لسرعة المعالجة.\n' +
        '• **القوانين:** يُمنع فتح التذاكر العشوائية أو منشن الإدارة بدون سبب.'
      )
      .setFooter({ text: 'TM MARKET • Ticket System' })
      .setTimestamp();

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('open_admin_ticket')
        .setLabel('فتح تذكرة')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('📩')
    );

    await interaction.channel.send({ embeds: [embed], components: [row] });
    await interaction.reply({ content: 'تم إرسال لوحة التذاكر بنجاح.', ephemeral: true });
  }
};
