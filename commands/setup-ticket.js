const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('setup-ticket')
    .setDescription('إرسال لوحة التذاكر بقائمة منسدلة لسيرفر TM MARKET')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0x2563EB)
      .setTitle('TM MARKET | مركز خدمة العملاء والطلبات')
      .setDescription(
        'أهلاً بك في قسم الدعم الفني والطلبات.\n' +
        'لفتح تذكرة جديدة، اختر القسم المناسب من القائمة أدناه وسيتم الرد عليك من قبل فريقنا في أقرب وقت ممكن.\n\n' +
        '**ملاحظات مهمة قبل فتح التذكرة:**\n' +
        '• يُرجى الالتزام بقوانين السيرفر واحترام طاقم العمل.\n' +
        '• حدّد طلبك أو استفسارك بوضوح لتسريع الخدمة.\n' +
        '• يُمنع فتح تذكرة بدون سبب أو إزعاج الإدارة.'
      )
      .setFooter({ text: 'نظام التذاكر • TM MARKET' })
      .setTimestamp();

    const menu = new StringSelectMenuBuilder()
      .setCustomId('tm_ticket_select')
      .setPlaceholder('اختر نوع التذكرة لفتحها...')
      .addOptions([
        {
          label: 'منتجات الديسكورد',
          description: 'منتجات الديسكورد والخدمات الرقمية',
          value: 'discord_products',
          emoji: '🛒'
        },
        {
          label: 'الاشتراكات',
          description: 'تفعيل جميع أنواع الاشتراكات والمنصات',
          value: 'subscriptions',
          emoji: '📺'
        },
        {
          label: 'للصرف',
          description: 'خدمة صرف وتحويل العملات والرصيد بسرعة وأمان',
          value: 'exchange',
          emoji: '💱'
        },
        {
          label: 'الدعم الفني والاستفسار',
          description: 'للاستفسارات العامة، طلب أشياء أخرى، أو شكوى',
          value: 'support',
          emoji: '🎧'
        },
        {
          label: 'تحديث القائمة',
          description: 'إعادة ضبط القائمة لاختيار قسم آخر',
          value: 'reset_menu',
          emoji: '🔄'
        }
      ]);

    const row = new ActionRowBuilder().addComponents(menu);

    await interaction.channel.send({ embeds: [embed], components: [row] });
    await interaction.reply({ content: 'تم إرسال لوحة التذاكر بنجاح.', ephemeral: true });
  }
};
