const { SlashCommandBuilder, EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const https = require('https');
const { generateCustomQRCode } = require('./src/utils/qrCodeGenerator.js');

module.exports = {
    data: new SlashCommandBuilder()
        .setName('gerar-cobranca')
        .setDescription('Gera uma cobrança via EfiBank com QR Code Pix')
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
        try {
            // Verificar permissões do usuário (apenas usuários com o cargo de suporte)
            const supportRoleId = process.env.SUPPORT_ROLE;
            const member = interaction.member;

            if (!supportRoleId || !member.roles.cache.has(supportRoleId)) {
                return interaction.reply({ 
                    content: '❌ Você não tem permissão para usar este comando.', 
                    ephemeral: true 
                });
            }

            // Verificar se o comando está sendo usado na categoria correta
            const ticketCategoryId = process.env.TICKET_CATEGORY;
            const channel = interaction.channel;
            
            if (!ticketCategoryId || !channel.parent || channel.parent.id !== ticketCategoryId) {
                return interaction.reply({ 
                    content: '❌ Este comando só pode ser usado em canais dentro da categoria de tickets.', 
                    ephemeral: true 
                });
            }

            // Obter os valores dos parâmetros
            const valor = interaction.options.getNumber('valor');
            const descricao = interaction.options.getString('descricao') || `Pagamento para Nebula Cloud - ${interaction.user.username}`;

            await interaction.deferReply();

            // Criar cobrança no EfiBank
            const cobranca = await criarCobrancaEfiBank(valor, descricao);
            
            if (!cobranca) {
                return interaction.editReply('❌ Ocorreu um erro ao gerar a cobrança. Por favor, tente novamente.');
            }

// Criar embed com informações da cobrança
const embed = new EmbedBuilder()
    .setTitle('🤑 Pagamento via PIX')
    .setDescription([
        `### Informações do Pagamento`,
        `**Valor:** R$ ${valor.toFixed(2)}`,
        `**Descrição:** ${descricao}`,
        '',
        '> Escaneie o QR Code abaixo para pagar ou clique no botão "Pix Copia e Cola".'
    ].join('\n'))
    .setImage('attachment://qrcode.png')
    .setColor('#0088FF')
    .setFooter({ 
        text: `ID da cobrança: ${cobranca.txid} • Válido por 15 minutos`,
        iconURL: 'https://www.bcb.gov.br/content/estabilidadefinanceira/pix/logo_pix.png'
    })
    .setTimestamp()
    .setThumbnail('https://www.bcb.gov.br/content/estabilidadefinanceira/pix/logo_pix.png');

// Criar botão para copiar o código Pix
const row = new ActionRowBuilder()
    .addComponents(
        new ButtonBuilder()
            .setCustomId(`pixCopiaECola_${cobranca.txid}`)
            .setLabel('Pix Copia e Cola')
            .setStyle(ButtonStyle.Primary)
            .setEmoji('📋')
    );

            // Converter o QR Code para buffer para enviar como anexo
            const qrCodeBuffer = Buffer.from(cobranca.qrCodeBase64.split(',')[1], 'base64');
            
            // Enviar mensagem com embed, anexo e botão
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

        } catch (error) {
            console.error('Erro ao gerar cobrança:', error);
            return interaction.replied || interaction.deferred 
                ? interaction.editReply('❌ Ocorreu um erro ao gerar a cobrança. Por favor, tente novamente.')
                : interaction.reply({ content: '❌ Ocorreu um erro ao gerar a cobrança. Por favor, tente novamente.', ephemeral: true });
        }
    }
};

/**
 * Obtém o token de acesso do EfiBank
 * @returns {Promise<string>} - Token de acesso
 */
async function getEfiAccessToken() {
    try {
        const clientId = process.env.EFI_CLIENT_ID;
        const clientSecret = process.env.EFI_CLIENT_SECRET;
        const certPath = process.env.EFI_CERT_PATH;
        
        if (!clientId || !clientSecret || !certPath) {
            console.error('Credenciais do EfiBank não configuradas');
            return null;
        }

        // Ler o certificado
        const cert = fs.readFileSync(path.resolve(certPath));
        
        // Configurar o agente HTTPS com o certificado
        const agent = new https.Agent({
            pfx: cert,
            passphrase: ''  // Se o certificado tiver senha, incluir aqui
        });

        // Credenciais em base64
        const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
        
        // Fazer requisição para obter o token
        const response = await axios.post(
            'https://pix.api.efipay.com.br/oauth/token',
            { grant_type: 'client_credentials' },
            {
                headers: {
                    'Authorization': `Basic ${credentials}`,
                    'Content-Type': 'application/json'
                },
                httpsAgent: agent
            }
        );

        if (!response.data || !response.data.access_token) {
            console.error('Resposta inválida ao obter token EfiBank:', response.data);
            return null;
        }

        return response.data.access_token;
    } catch (error) {
        console.error('Erro ao obter token EfiBank:', error.response?.data || error.message);
        return null;
    }
}

/**
 * Cria uma cobrança no EfiBank
 * @param {number} valor - Valor da cobrança
 * @param {string} descricao - Descrição da cobrança
 * @param {number} validadeMinutos - Validade da cobrança em minutos (padrão: 15)
 * @param {string} nomeDevedor - Nome do devedor (opcional, padrão: "Cliente Nebula")
 * @param {string} cpfDevedor - CPF do devedor (opcional, padrão: CPF fictício)
 * @returns {Promise<Object>} - Objeto com informações da cobrança
 */
async function criarCobrancaEfiBank(valor, descricao, validadeMinutos = 15, nomeDevedor = "Cliente Nebula", cpfDevedor = "33877493840") {
    try {
        const accessToken = await getEfiAccessToken();
        
        if (!accessToken) {
            console.error('Não foi possível obter o token de acesso do EfiBank');
            return null;
        }
        
        const certPath = process.env.EFI_CERT_PATH;
        const pixKey = process.env.EFI_PIX;
        
        if (!certPath || !pixKey) {
            console.error('Configurações do EfiBank incompletas');
            return null;
        }

        // Ler o certificado
        const cert = fs.readFileSync(path.resolve(certPath));
        
        // Configurar o agente HTTPS com o certificado
        const agent = new https.Agent({
            pfx: cert,
            passphrase: '' // Se o certificado tiver senha, incluir aqui
        });

        // Gerar identificador único para a transação (txid)
        const txid = generateTxid();
        
        // Configurar dados da cobrança
        const cobData = {
            calendario: {
                expiracao: validadeMinutos * 60 // Converter minutos para segundos
            },
            devedor: {
                nome: nomeDevedor,
                cpf: cpfDevedor
            },
            valor: {
                original: valor.toFixed(2)
            },
            chave: pixKey,
            solicitacaoPagador: descricao.substring(0, 140), // Limitar a 140 caracteres
            infoAdicionais: [
                {
                    nome: "Pagamento",
                    valor: "Nebula Cloud"
                }
            ]
        };

        // Criar cobrança imediata
        const cobResponse = await axios.put(
            `https://api-pix.gerencianet.com.br/v2/cob/${txid}`,
            cobData,
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json'
                },
                httpsAgent: agent
            }
        );

        if (!cobResponse.data || !cobResponse.data.txid) {
            console.error('Resposta inválida ao criar cobrança EfiBank:', cobResponse.data);
            return null;
        }

        // Gerar QR Code para a cobrança
        const qrCodeResponse = await axios.get(
            `https://api-pix.gerencianet.com.br/v2/loc/${cobResponse.data.loc.id}/qrcode`,
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`
                },
                httpsAgent: agent
            }
        );

        if (!qrCodeResponse.data || !qrCodeResponse.data.imagemQrcode) {
            console.error('Resposta inválida ao gerar QR Code EfiBank:', qrCodeResponse.data);
            return null;
        }

        // Gerar QR Code personalizado com a logo da Nebula
        let qrCodeBase64;
        try {
            // Usar o código PIX para gerar QR Code personalizado
            qrCodeBase64 = await generateCustomQRCode(qrCodeResponse.data.qrcode, 300);
        } catch (error) {
            console.error('Erro ao gerar QR Code personalizado, usando o padrão:', error);
            // Fallback para o QR Code padrão da API
            qrCodeBase64 = qrCodeResponse.data.imagemQrcode;
            if (!qrCodeBase64.startsWith('data:image/png;base64,')) {
                qrCodeBase64 = `data:image/png;base64,${qrCodeBase64}`;
            }
        }

        return {
            txid: cobResponse.data.txid,
            qrCodeBase64: qrCodeBase64,
            pixCopiaECola: qrCodeResponse.data.qrcode,
            loc: cobResponse.data.loc.id
        };

    } catch (error) {
        console.error('Erro ao criar cobrança no EfiBank:', error.response?.data || error.message);
        return null;
    }
}

/**
 * Gera um identificador único para a transação (txid)
 * @returns {string} - Identificador único
 */
function generateTxid() {
    // Gerar string aleatória de 26 a 35 caracteres (apenas letras e números)
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const length = Math.floor(Math.random() * 10) + 26; // Entre 26 e 35 caracteres
    let result = '';
    
    for (let i = 0; i < length; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    
    return result;
}

/**
 * Consulta o status de uma cobrança no EfiBank
 * @param {string} txid - ID da transação
 * @returns {Promise<string>} - Status da cobrança
 */
async function consultarStatusCobranca(txid) {
    try {
        console.log(`[EFI] Consultando status para txid: ${txid}`);
        
        const accessToken = await getEfiAccessToken();
        
        if (!accessToken) {
            console.error('[EFI] Não foi possível obter o token de acesso do EfiBank');
            return null;
        }
        
        console.log('[EFI] Token de acesso obtido com sucesso');
        
        const certPath = process.env.EFI_CERT_PATH;
        
        if (!certPath) {
            console.error('[EFI] Caminho do certificado não configurado');
            return null;
        }
        
        console.log(`[EFI] Usando certificado: ${certPath}`);

        // Ler o certificado
        const cert = fs.readFileSync(path.resolve(certPath));
        
        // Configurar o agente HTTPS com o certificado
        const agent = new https.Agent({
            pfx: cert,
            passphrase: '' // Se o certificado tiver senha, incluir aqui
        });

        console.log(`[EFI] Fazendo requisição para: https://api-pix.gerencianet.com.br/v2/cob/${txid}`);

        // Consultar cobrança
        const response = await axios.get(
            `https://api-pix.gerencianet.com.br/v2/cob/${txid}`,
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`
                },
                httpsAgent: agent
            }
        );

        console.log(`[EFI] Resposta da API:`, JSON.stringify(response.data, null, 2));

        if (!response.data || !response.data.status) {
            console.error('[EFI] Resposta inválida ao consultar cobrança:', response.data);
            return null;
        }

        console.log(`[EFI] Status da cobrança: ${response.data.status}`);
        return response.data.status;
    } catch (error) {
        console.error('[EFI] Erro ao consultar status da cobrança:', error.response?.data || error.message);
        if (error.response) {
            console.error('[EFI] Status HTTP:', error.response.status);
            console.error('[EFI] Headers:', error.response.headers);
        }
        return null;
    }
}

/**
 * Inicia a verificação automática de pagamento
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

    const interval = setInterval(async () => {
        try {
            // Verificar status do pagamento
            const status = await consultarStatusCobranca(txid);
            
            if (!status) {
                verificacoes++;
                
                if (verificacoes >= maxVerificacoes) {
                    clearInterval(interval);
                    console.error('Verificação de pagamento cancelada após múltiplos erros');
                }
                
                return;
            }

            // Buscar a mensagem original
            const fetchedMessage = await interaction.channel.messages.fetch(messageId).catch(e => {
                console.error('Erro ao buscar mensagem:', e);
                return null;
            });
            
            if (!fetchedMessage) {
                console.error('Mensagem não encontrada, cancelando verificação');
                clearInterval(interval);
                return;
            }

            // Se o pagamento foi aprovado (CONCLUIDA)
            if (status === 'CONCLUIDA') {
                clearInterval(interval);

                // Criar embed de pagamento aprovado
                const embedAprovado = new EmbedBuilder()
                    .setTitle('✅ Pagamento Aprovado')
                    .setDescription(`**Valor:** R$ ${valor.toFixed(2)}\n**Descrição:** ${descricao}\n\nO pagamento foi confirmado com sucesso!`)
                    .setColor('#00b94d') // Verde
                    .setFooter({ text: `ID da cobrança: ${txid}` })
                    .setTimestamp();

                // Atualizar a mensagem
                await interaction.editReply({
                    embeds: [embedAprovado],
                    components: []
                }).catch(e => console.error('Erro ao atualizar mensagem após aprovação:', e));

                // Enviar mensagem adicional no canal
                await interaction.channel.send({
                    content: `<@${interaction.user.id}> O pagamento de R$ ${valor.toFixed(2)} foi confirmado com sucesso!`,
                }).catch(e => console.error('Erro ao enviar mensagem de confirmação:', e));
            }

            // Incrementar contador de verificações
            verificacoes++;

            // Se atingiu o número máximo de verificações (15 minutos)
            if (verificacoes >= maxVerificacoes) {
                clearInterval(interval);

                // Verificar o status final
                if (status !== 'CONCLUIDA') {
                    // Criar embed de pagamento expirado
                    const embedExpirado = new EmbedBuilder()
                        .setTitle('⏱️ Pagamento Expirado')
                        .setDescription(`**Valor:** R$ ${valor.toFixed(2)}\n**Descrição:** ${descricao}\n\nO tempo para pagamento expirou. Gere uma nova cobrança se necessário.`)
                        .setColor('#ff0000') // Vermelho
                        .setFooter({ text: `ID da cobrança: ${txid}` })
                        .setTimestamp();

                    // Atualizar a mensagem
                    await interaction.editReply({
                        embeds: [embedExpirado],
                        components: []
                    }).catch(e => console.error('Erro ao atualizar mensagem após expiração:', e));
                }
            }

        } catch (error) {
            console.error('Erro ao verificar pagamento:', error);
            // Não interromper o intervalo em caso de erro na verificação
            verificacoes++;
            
            // Se houver muitos erros consecutivos, cancelar a verificação
            if (verificacoes >= maxVerificacoes) {
                clearInterval(interval);
                console.error('Verificação de pagamento cancelada após múltiplos erros');
            }
        }
    }, 15000); // Verificar a cada 15 segundos
}

/**
 * Manipulador para o botão "Pix Copia e Cola"
 * @param {Object} interaction - Objeto de interação do Discord
 */
async function handlePixCopiaEColaButton(interaction) {
    if (!interaction.isButton()) return;
    
    if (interaction.customId.startsWith('pixCopiaECola_')) {
        try {
            // Adiar a resposta para evitar o erro de interação desconhecida
            await interaction.deferReply({ ephemeral: true });
            
            const txid = interaction.customId.split('_')[1];
            
            // Obter o token de acesso
            const accessToken = await getEfiAccessToken();
            
            if (!accessToken) {
                return interaction.editReply({ 
                    content: '❌ Não foi possível autenticar com o EfiBank.'
                });
            }
            
            // Consultar status da cobrança
            const status = await consultarStatusCobranca(txid);
            
            if (status === 'CONCLUIDA') {
                return interaction.editReply({ 
                    content: '✅ Este pagamento já foi aprovado!'
                });
            }
            
            // Consultar a cobrança para obter o QR Code
            const certPath = process.env.EFI_CERT_PATH;
            
            // Ler o certificado
            const cert = fs.readFileSync(path.resolve(certPath));
            
            // Configurar o agente HTTPS com o certificado
            const agent = new https.Agent({
                pfx: cert,
                passphrase: '' // Se o certificado tiver senha, incluir aqui
            });
            
            // Obter a cobrança
            const cobResponse = await axios.get(
                `https://api-pix.gerencianet.com.br/v2/cob/${txid}`,
                {
                    headers: {
                        'Authorization': `Bearer ${accessToken}`
                    },
                    httpsAgent: agent
                }
            );
            
            if (!cobResponse.data || !cobResponse.data.loc || !cobResponse.data.loc.id) {
                return interaction.editReply({ 
                    content: '❌ Não foi possível obter informações da cobrança.'
                });
            }
            
            // Obter o QR Code
            const qrCodeResponse = await axios.get(
                `https://api-pix.gerencianet.com.br/v2/loc/${cobResponse.data.loc.id}/qrcode`,
                {
                    headers: {
                        'Authorization': `Bearer ${accessToken}`
                    },
                    httpsAgent: agent
                }
            );
            
            if (!qrCodeResponse.data || !qrCodeResponse.data.qrcode) {
                return interaction.editReply({ 
                    content: '❌ Não foi possível obter o código PIX.'
                });
            }
            
            // Responder com o código para copiar
            await interaction.editReply({ 
                content: `**PIX Copia e Cola**\n\`\`\`\n${qrCodeResponse.data.qrcode}\n\`\`\`\nCopie o código acima e cole no seu aplicativo de banco para efetuar o pagamento.`
            });
            
        } catch (error) {
            console.error('Erro ao buscar código PIX:', error);
            // Verificar se a interação já foi respondida
            if (interaction.deferred || interaction.replied) {
                await interaction.editReply({ 
                    content: '❌ Ocorreu um erro ao buscar o código PIX. Por favor, tente novamente.'
                }).catch(e => console.error('Erro ao responder após falha:', e));
            } else {
                await interaction.reply({ 
                    content: '❌ Ocorreu um erro ao buscar o código PIX. Por favor, tente novamente.', 
                    ephemeral: true 
                }).catch(e => console.error('Erro ao responder após falha:', e));
            }
        }
    }
}

// Exportar as funções para serem usadas em outros módulos
/**
 * Consulta o saldo disponível na conta EfiBank
 * @param {boolean} bloqueios - Se deve incluir saldos bloqueados (padrão: false)
 * @returns {Promise<Object>} - Objeto com informações do saldo
 */
async function consultarSaldoEfiBank(bloqueios = false) {
    try {
        const accessToken = await getEfiAccessToken();
        
        if (!accessToken) {
            console.error('Não foi possível obter o token de acesso do EfiBank');
            return null;
        }

        const certPath = process.env.EFI_CERT_PATH;
        if (!certPath) {
            console.error('Caminho do certificado EfiBank não configurado');
            return null;
        }

        // Ler o certificado
        const cert = fs.readFileSync(path.resolve(certPath));
        
        // Configurar o agente HTTPS com o certificado
        const agent = new https.Agent({
            pfx: cert,
            passphrase: ''  // Se o certificado tiver senha, incluir aqui
        });

        // Fazer requisição para consultar saldo
        const response = await axios.get(
            `https://pix.api.efipay.com.br/v2/gn/saldo?bloqueios=${bloqueios}`,
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json'
                },
                httpsAgent: agent
            }
        );

        if (!response.data) {
            console.error('Resposta inválida ao consultar saldo EfiBank:', response.data);
            return null;
        }

        return response.data;
    } catch (error) {
        console.error('Erro ao consultar saldo EfiBank:', error.response?.data || error.message);
        return null;
    }
}

module.exports.handlePixCopiaEColaButton = handlePixCopiaEColaButton;
module.exports.criarCobrancaEfiBank = criarCobrancaEfiBank;
module.exports.consultarStatusCobranca = consultarStatusCobranca;
module.exports.consultarSaldoEfiBank = consultarSaldoEfiBank;