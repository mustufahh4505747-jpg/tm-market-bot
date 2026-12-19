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
      .setImage('https://media.discordapp.net/attachments/1582609424479027200/1583926391576072213/33b1396992846d8a.png')
      .setFooter({ text: 'TM MARKET • Orders System' })
      .setTimestamp();

    const menu = new StringSelectMenuBuilder()
      .setCustomId('tm_ticket_select')
      .setPlaceholder('اختر قسم الطلب...')
      .addOptions(
        {
          label: 'منتجات الديسكورد',
          description: 'بوستات، نيترو، حسابات وخدمات دسكورد المتنوعة',
          value: 'discord_products',
          emoji:{ id: '1583908390235541684', name: 'discord_products', animated: true }
        },
        {
          label: 'الاشتراكات',
          description: 'تفعيل وشراء اشتراكات رقمية، برامج ومنصات مضمونة',
          value: 'subscriptions',
          emoji:{ id: '1583909596479619232', name: 'subscriptions', animated: false }
        },
        {
          label: 'للصرف',
          description: 'تحويل وصرف العملات والرصيد الرقمي بأسرع وقت',
          value: 'exchange',
          emoji:{ id: '1583909781515804722', name: 'exchange', animated: false }
        },
        {
          label: 'الدعم الفني والاستفسار',
          description: 'أسئلة عامة، طلبات خاصة أو رفع شكوى للإدارة',
          value: 'support',
          emoji:{ id: '1583909887107272938', name: 'support', animated: true }
        },
        {
          label: 'تحديث القائمة',
          description: 'إعادة تعيين التحديد لاختيار قسم جديد',
          value: 'reset_menu',
          emoji:{ id: '1583910296798367824', name: 'refresh', animated: false }
        }
      );

    const row = new ActionRowBuilder().addComponents(menu);

    await interaction.channel.send({ embeds: [embed], components: [row] });
    await interaction.reply({ content: 'تم إرسال قائمة الطلبات بنجاح.', ephemeral: true });
  }
};
