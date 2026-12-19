const { SlashCommandBuilder, EmbedBuilder } = require('discord.js');

module.exports = {
  data: new SlashCommandBuilder()
    .setName('tax')
    .setDescription('حساب ضريبة ProBot')
    .addIntegerOption((option) =>
      option
        .setName('amount')
        .setDescription('المبلغ المطلوب')
        .setRequired(true)
        .setMinValue(1)
    ),

  async execute(interaction) {
    const amount = interaction.options.getInteger('amount');
    const tax = Math.ceil(amount * (0.05 / 0.95));
    const total = amount + tax;

    const embed = new EmbedBuilder()
      .setTitle('حاسبة ضريبة ProBot — TM MARKET')
      .setColor(0x2b2d31)
      .addFields(
        { name: 'المبلغ الأساسي', value: amount.toLocaleString('en-US'), inline: true },
        { name: 'الضريبة', value: tax.toLocaleString('en-US'), inline: true },
        { name: 'المبلغ الإجمالي للتحويل', value: total.toLocaleString('en-US'), inline: true }
      );

    await interaction.reply({ embeds: [embed] });
  }
};
