const {
  SlashCommandBuilder,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  PermissionsBitField,
  MessageFlags
} = require('discord.js');

function resolveEmoji(guild, id, name, animated = false) {
  if (!id) return undefined;
  const cached = guild?.emojis?.cache?.get(id);
  if (cached) {
    return {
      id: cached.id,
      name: cached.name || name,
      animated: Boolean(cached.animated ?? animated)
    };
  }
  return { id, name, animated: Boolean(animated) };
}

module.exports = {
  data: new SlashCommandBuilder()
    .setName('order-ticket')
    .setDescription('إرسال لوحة فتح التذاكر والطلبات في الروم الحالي'),

  async execute(interaction) {
    if (!interaction.guild || !interaction.channel) {
      await interaction.reply({
        content: 'يجب استخدام هذا الأمر داخل روم في السيرفر.',
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const memberPerms = interaction.memberPermissions ?? interaction.member?.permissions;
    const isAdmin =
      memberPerms &&
      (memberPerms.has?.(PermissionsBitField.Flags.Administrator) ||
        memberPerms.has?.(PermissionsBitField.Flags.ManageGuild));

    if (!isAdmin) {
      await interaction.reply({
        content: 'هذا الأمر مخصص للإدارة فقط.',
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const botMember =
      interaction.guild.members.me ||
      (await interaction.guild.members.fetch(interaction.client.user.id).catch(() => null));
    const botPerms = interaction.channel.permissionsFor(botMember);

    if (
      !botPerms?.has(PermissionsBitField.Flags.ViewChannel) ||
      !botPerms?.has(PermissionsBitField.Flags.SendMessages) ||
      !botPerms?.has(PermissionsBitField.Flags.EmbedLinks)
    ) {
      await interaction.reply({
        content: 'البوت لا يملك صلاحية (View Channel / Send Messages / Embed Links) في هذا الروم.',
        flags: MessageFlags.Ephemeral
      });
      return;
    }

    const embed = new EmbedBuilder()
      .setColor(0x2B2D31)
      .setTitle('🎫 نظام التذاكر • TM MARKET')
      .setDescription(
        'للطلب أو الاستفسار يرجى اختيار القسم المناسب من القائمة بالأسفل لفتح تذكرة جديدة.\n\n' +
        '• **منتجات الدسكورد:** منتجات وخدمات دسكورد.\n' +
        '• **الاشتراكات:** اشتراكات رقمية ومنصات.\n' +
        '• **للصرف:** تحويل العملات والرصيد.\n' +
        '• **الدعم الفني و الاستفسار:** استفسارات عامة أو شكوى.'
      )
      .setFooter({ text: 'TM MARKET • Tickets' })
      .setTimestamp();

    const menu = new StringSelectMenuBuilder()
      .setCustomId('tm_ticket_select')
      .setPlaceholder('اختر نوع التذكرة لفتحها...')
      .addOptions(
        {
          label: 'منتجات الدسكورد',
          description: 'منتجات وخدمات دسكورد بشكل عام',
          value: 'discord_products',
          emoji: resolveEmoji(interaction.guild, '1583908390235541684', 'discord_products', true)
        },
        {
          label: 'الاشتراكات',
          description: 'لشراء وتفعيل جميع أنواع الاشتراكات الرقمية والمنصات',
          value: 'subscriptions',
          emoji: resolveEmoji(interaction.guild, '1583909596479619232', 'subscriptions', false)
        },
        {
          label: 'للصرف',
          description: 'خدمة صرف وتحويل العملات والرصيد الرقمي بسرعة وأمان',
          value: 'exchange',
          emoji: resolveEmoji(interaction.guild, '1583909781515804722', 'exchange', false)
        },
        {
          label: 'الدعم الفني و الاستفسار',
          description: 'للاستفسارات العامة، طلب أشياء أخرى، شكوى',
          value: 'support',
          emoji: resolveEmoji(interaction.guild, '1583909887107272938', 'support', true)
        },
        {
          label: 'تحديث القائمة',
          description: 'إعادة ضبط القائمة لاختيار قسم آخر',
          value: 'reset_menu',
          emoji: resolveEmoji(interaction.guild, '1583910296798367824', 'refresh', false)
        }
      );

    const row = new ActionRowBuilder().addComponents(menu);

    try {
      await interaction.channel.send({
        embeds: [embed],
        components: [row]
      });

      await interaction.reply({
        content: 'تم إرسال لوحة التذاكر بنجاح.',
        flags: MessageFlags.Ephemeral
      });
    } catch (err) {
      console.error('order-ticket send error:', err);
      const code = err?.code ?? err?.rawError?.code;
      const message =
        code === 50014
          ? 'فشل إرسال القائمة بسبب واحد أو أكثر من الإيموجيات (تأكد أنها موجودة في السيرفر أو مرفوعة للتطبيق).'
          : 'حدث خطأ أثناء إرسال لوحة التذاكر.';

      if (interaction.replied || interaction.deferred) {
        await interaction.followUp({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
      } else {
        await interaction.reply({ content: message, flags: MessageFlags.Ephemeral }).catch(() => {});
      }
    }
  }
};
