const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { criarCobrancaEfiBank, consultarStatusCobranca } = require('../functions/efi/efiUtilsVercel.js');

const ALLOWED_CATEGORIES = [
  '1408163453268398080',
  '1408163202541420594',
  '1363700474993311906'
];
const SUPPORT_ROLE_ID = '1363700455795982347';

module.exports = {
  data: new SlashCommandBuilder()
    .setName('payment')
    .setDescription('[PUBLICO] Gera uma cobrança via EfiBank com QR Code Pix')
    .addNumberOption(option =>
      option.setName('valor')
        .setDescription('Valor da cobrança em reais')
        .setRequired(true)
        .setMinValue(1)
    )
    .addStringOption(option =>
      option.setName('descricao')
        .setDescription('Descrição da cobrança')
        .setRequired(false)
    ),

  async execute(interaction) {
    // Verifica se o usuário tem o cargo correto
    if (!interaction.member.roles.cache.has(SUPPORT_ROLE_ID)) {
      return interaction.reply({ content: '<:Cancel:1383102045451456572> Você não tem permissão para usar este comando.', ephemeral: true });
    }

    // Verifica se o canal está em uma das categorias permitidas
    if (!interaction.channel.parent || !ALLOWED_CATEGORIES.includes(interaction.channel.parent.id)) {
      return interaction.reply({ content: '<:Cancel:1383102045451456572> Este comando só pode ser usado em canais de atendimento.', ephemeral: true });
    }

    const valor = interaction.options.getNumber('valor');
    const descricao = interaction.options.getString('descricao') || `Pagamento para Nebula Cloud - ${interaction.user.username}`;

    await interaction.deferReply();

    // Cria a cobrança
    const cobranca = await criarCobrancaEfiBank(valor, descricao);

    if (!cobranca) {
      return interaction.editReply('<:Cancel:1383102045451456572> Ocorreu um erro ao gerar a cobrança. Por favor, tente novamente.');
    }

    // Cria o embed com as informações da cobrança
    const embed = new EmbedBuilder()
      .setTitle('<:PIX:1415453472178045039> Pagamento via PIX')
      .setDescription([
        `### Informações do Pagamento`,
        `**Valor:** R$ ${valor.toFixed(2)}`,
        `**Descrição:** ${descricao}`,
        '',
        '> Escaneie o QR Code abaixo para pagar ou clique no botão "Pix Copia e Cola".'
      ].join('\n'))
      .setImage('attachment://qrcode.png')
      .setColor(null)
      .setTimestamp()

    // Cria o botão para copiar o código Pix
    const row = new ActionRowBuilder()
      .addComponents(
        new ButtonBuilder()
          .setCustomId(`pixCopiaECola_${cobranca.txid}`)
          .setLabel('Copia e Cola')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji('<:Money:1383102246476189797>')
      );

    // Converte o QR Code para buffer para enviar como anexo
    const qrCodeBuffer = Buffer.from(cobranca.qrCodeBase64.split(',')[1], 'base64');

    // Envia a mensagem com embed, anexo e botão
    const message = await interaction.editReply({
      embeds: [embed],
      components: [row],
      files: [{
        attachment: qrCodeBuffer,
        name: 'qrcode.png',
      }]
    });

    // Iniciar verificação automática de pagamento
    iniciarVerificacaoPagamento(interaction, message.id, cobranca, valor, descricao);
  }
};

/**
 * Inicia a verificação automática de pagamento com polling melhorado
 * @param {Object} interaction - Objeto de interação do Discord
 * @param {string} messageId - ID da mensagem enviada com o QR Code
 * @param {Object} cobranca - Informações da cobrança
 * @param {number} valor - Valor da cobrança
 * @param {string} descricao - Descrição da cobrança
 */
async function iniciarVerificacaoPagamento(interaction, messageId, cobranca, valor, descricao) {
    const txid = cobranca.txid;
    let verificacoes = 0;
    const maxVerificacoes = 60; // 15 minutos (60 verificações a cada 15 segundos)
    let intervalosConsecutivos = 0; // Para controlar a frequência das verificações

    console.log(`[Payment] Iniciando verificação de pagamento para txid: ${txid}`);

    const interval = setInterval(async () => {
        try {
            intervalosConsecutivos++;
            
            // Verificar status do pagamento
            console.log(`[Payment] Verificação ${verificacoes + 1}/${maxVerificacoes} para txid: ${txid}`);
            const status = await consultarStatusCobranca(txid);
            
            if (!status) {
                console.log(`[Payment] Status não encontrado para txid: ${txid}`);
                verificacoes++;
                if (verificacoes >= maxVerificacoes) {
                    clearInterval(interval);
                    console.log(`[Payment] Verificação finalizada por timeout para txid: ${txid}`);
                }
                return;
            }

            console.log(`[Payment] Status atual: ${status} para txid: ${txid}`);

            // Buscar a mensagem original
            const fetchedMessage = await interaction.channel.messages.fetch(messageId).catch(e => {
                console.error(`[Payment] Erro ao buscar mensagem para txid ${txid}:`, e);
                return null;
            });
            
            if (!fetchedMessage) {
                console.log(`[Payment] Mensagem não encontrada, cancelando verificação para txid: ${txid}`);
                clearInterval(interval);
                return;
            }

            // Se o pagamento foi aprovado (CONCLUIDA)
            if (status === 'CONCLUIDA') {
                console.log(`[Payment] ✅ Pagamento APROVADO para txid: ${txid}`);
                
                // Atualizar embed para mostrar pagamento aprovado
                const embedAprovado = new EmbedBuilder()
                    .setTitle('<:Check:1383102071611588680> Pagamento Aprovado')
                    .setDescription([
                        `### <:Rocket:1383102289425989804> Pagamento Confirmado com Sucesso!`,
                        `**Valor:** R$ ${valor.toFixed(2)}`,
                        `**Descrição:** ${descricao}`,
                        `**Status:** Pagamento aprovado e processado`,
                        `**Hora:** ${new Date().toLocaleString('pt-BR')}`,
                        '',
                        '> <:Check:1383102071611588680> **Seu pagamento foi confirmado! Obrigado pela preferência.**'
                    ].join('\n'))
                    .setColor(null)
                    .setTimestamp();

                // Criar botão de recibo (opcional)
                const rowAprovado = new ActionRowBuilder()
                    .addComponents(
                        new ButtonBuilder()
                            .setCustomId(`recibo_${txid}`)
                            .setLabel('Ver Detalhes')
                            .setStyle(ButtonStyle.Success)
                            .setEmoji('<:Embed:1384549423127990338>')
                    );

                // Atualizar a mensagem
                await fetchedMessage.edit({
                    embeds: [embedAprovado],
                    components: [rowAprovado],
                    files: [] // Remove o anexo do QR code
                });

                // Enviar mensagem de confirmação no canal
                await interaction.followUp({
                    content: `<:Check:1383102071611588680> **Pagamento confirmado!** A cobrança de **R$ ${valor.toFixed(2)}** foi paga com sucesso. ID: \`${txid}\``,
                    ephemeral: false
                });

                clearInterval(interval);
                console.log(`[Payment] Verificação finalizada - pagamento aprovado para txid: ${txid}`);
                return;
            }

            // Se a cobrança foi removida ou cancelada
            if (status === 'REMOVIDA_PELO_USUARIO_RECEBEDOR' || status === 'REMOVIDA_PELO_PSP') {
                console.log(`[Payment] ❌ Cobrança removida/cancelada para txid: ${txid}`);
                
                const embedCancelado = new EmbedBuilder()
                    .setTitle('<:xsAlert:1407828867514896525> Cobrança Cancelada')
                    .setDescription([
                        `### Cobrança Cancelada`,
                        `**Valor:** R$ ${valor.toFixed(2)}`,
                        `**Descrição:** ${descricao}`,
                        '',
                        '> <:Cancel:1383102045451456572> **Esta cobrança foi cancelada. Gere uma nova se necessário.**'
                    ].join('\n'))
                    .setColor(null)
                    .setTimestamp();

                await fetchedMessage.edit({
                    embeds: [embedCancelado],
                    components: []
                });

                clearInterval(interval);
                return;
            }

            // Incrementar contador de verificações
            verificacoes++;

            // Aumentar a frequência de verificação nos primeiros 5 minutos (verificar a cada 5 segundos)
            if (intervalosConsecutivos <= 60) { // 5 minutos = 60 verificações de 5s
                // Manter intervalo de 15s, mas fazer verificações mais frequentes para pagamentos recentes
                if (intervalosConsecutivos % 3 === 0) { // A cada 3 intervalos, fazer uma verificação extra
                    setTimeout(async () => {
                        try {
                            const statusExtra = await consultarStatusCobranca(txid);
                            if (statusExtra === 'CONCLUIDA') {
                                // Triggerar a verificação principal imediatamente
                                clearInterval(interval);
                                setTimeout(() => iniciarVerificacaoPagamento(interaction, messageId, cobranca, valor, descricao), 100);
                            }
                        } catch (error) {
                            console.error(`[Payment] Erro na verificação extra:`, error);
                        }
                    }, 5000); // 5 segundos após a verificação principal
                }
            }

            // Se atingiu o número máximo de verificações (15 minutos)
            if (verificacoes >= maxVerificacoes) {
                console.log(`[Payment] ⏰ Cobrança expirada por timeout para txid: ${txid}`);
                
                // Atualizar embed para mostrar que expirou
                const embedExpirado = new EmbedBuilder()
                    .setTitle('<:Cancel:1383102045451456572> Pagamento Expirado')
                    .setDescription([
                        `### Tempo Esgotado`,
                        `**Valor:** R$ ${valor.toFixed(2)}`,
                        `**Descrição:** ${descricao}`,
                        '',
                        '> <:Timer:1383102369193263145> **Este pagamento expirou após 15 minutos. Gere uma nova cobrança se necessário.**'
                    ].join('\n'))
                    .setColor(null)
                    .setTimestamp();

                // Remover botões
                await fetchedMessage.edit({
                    embeds: [embedExpirado],
                    components: []
                });

                clearInterval(interval);
            }

        } catch (error) {
            console.error(`[Payment] Erro ao verificar pagamento para txid ${txid}:`, error);
            verificacoes++;
            
            // Se houver muitos erros consecutivos, cancelar a verificação
            if (verificacoes >= maxVerificacoes) {
                clearInterval(interval);
                console.log(`[Payment] Verificação cancelada por erros consecutivos para txid: ${txid}`);
                
                try {
                    const fetchedMessage = await interaction.channel.messages.fetch(messageId);
                    if (fetchedMessage) {
                        const embedErro = new EmbedBuilder()
                            .setTitle('<:xsAlert:1407828867514896525> Erro na Verificação')
                            .setDescription([
                                `### Erro na Verificação do Pagamento`,
                                `**Valor:** R$ ${valor.toFixed(2)}`,
                                `**Descrição:** ${descricao}`,
                                '',
                                '> <:xsAlert:1407828867514896525> **Houve um erro ao verificar o status do pagamento. Verifique manualmente se necessário.**'
                            ].join('\n'))
                            .setColor(null)
                            .setTimestamp();

                        await fetchedMessage.edit({
                            embeds: [embedErro],
                            components: []
                        });
                    }
                } catch (editError) {
                    console.error(`[Payment] Erro ao atualizar mensagem após erros:`, editError);
                }
            }
        }
    }, 15000); // Verificar a cada 15 segundos

    // Fazer uma verificação inicial mais rápida após 5 segundos
    setTimeout(async () => {
        try {
            const statusInicial = await consultarStatusCobranca(txid);
            console.log(`[Payment] Verificação inicial para txid ${txid}: ${statusInicial}`);
            if (statusInicial === 'CONCLUIDA') {
                // Se já está pago na primeira verificação, triggerar o intervalo imediatamente
                clearInterval(interval);
                iniciarVerificacaoPagamento(interaction, messageId, cobranca, valor, descricao);
            }
        } catch (error) {
            console.error(`[Payment] Erro na verificação inicial:`, error);
        }
    }, 5000);
}