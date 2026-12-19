const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder
} = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('order-ticket')
    .setDescription('إرسال قائمة تذاكر الطلبات في روم الطلبات')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

  async execute(interaction) {
    const embed = new EmbedBuilder()
      .setColor(0x2B2D31)
      .setAuthor({ name: 'TM MARKET • الطلبات' })
      .setTitle('🛒 نظام الطلبات — TM MARKET')
      .setDescription(
        'اختر القسم المناسب من القائمة المنسدلة بالأسفل لفتح تذكرة طلب جديدة.\n\n' +
        '• **منتجات الديسكورد:** نيترو، حسابات، خدمات ديسكورد.\n' +
        '• **الاشتراكات:** اشتراكات رقمية متنوعة.\n' +
        '• **للصرف:** عمليات الصرف والتحويل.\n' +
        '• **الدعم الفني والاستفسار:** أي استفسار قبل الشراء.'
      )
      .setFooter({ text: 'TM MARKET • Orders System' })
      .setTimestamp();

    const menu = new StringSelectMenuBuilder()
      .setCustomId('tm_ticket_select')
      .setPlaceholder('اختر قسم الطلب...')
      .addOptions(
        {
          label: 'منتجات الديسكورد',
          description: 'فتح تذكرة لمنتجات الديسكورد',
          value: 'discord_products',
          emoji: '🎮'
        },
        {
          label: 'الاشتراكات',
          description: 'فتح تذكرة للاشتراكات',
          value: 'subscriptions',
          emoji: '📦'
        },
        {
          label: 'للصرف',
          description: 'فتح تذكرة لعمليات الصرف',
          value: 'exchange',
          emoji: '💱'
        },
        {
          label: 'الدعم الفني والاستفسار',
          description: 'استفسار أو مساعدة بخصوص الطلبات',
          value: 'support',
          emoji: '💬'
        },
        {
          label: 'تحديث القائمة',
          description: 'إعادة ضبط اختيار القائمة',
          value: 'reset_menu',
          emoji: '🔄'
        }
      );

    const row = new ActionRowBuilder().addComponents(menu);

    await interaction.channel.send({ embeds: [embed], components: [row] });
    await interaction.reply({ content: 'تم إرسال قائمة الطلبات بنجاح.', ephemeral: true });
  }
};
