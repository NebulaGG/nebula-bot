const axios = require('axios');
const https = require('https');
const { generateCustomQRCode } = require('../../utils/qrCodeGenerator.js');

/**
 * Cria um agente HTTPS usando certificados das variáveis de ambiente
 * @returns {https.Agent} - Agente HTTPS configurado
 */
function createHttpsAgent() {
    const cert = process.env.EFI_CERT_PEM;
    const key = process.env.EFI_KEY_PEM;
    const ca = process.env.EFI_CA_PEM; // Opcional, caso tenha cadeia de certificados
    
    if (!cert || !key) {
        throw new Error('Certificados EFI não configurados nas variáveis de ambiente');
    }
    
    const agentOptions = {
        cert: cert,
        key: key,
    };
    
    // Adicionar CA se disponível
    if (ca) {
        agentOptions.ca = ca;
    }
    
    return new https.Agent(agentOptions);
}

/**
 * Obtém o token de acesso do EfiBank usando variáveis de ambiente
 * @returns {Promise<string|null>} - Token de acesso
 */
async function getEfiAccessToken() {
    try {
        const clientId = process.env.EFI_CLIENT_ID;
        const clientSecret = process.env.EFI_CLIENT_SECRET;
        
        if (!clientId || !clientSecret) {
            console.error('Credenciais do EfiBank não configuradas');
            return null;
        }

        // Criar agente HTTPS com certificados das variáveis de ambiente
        const httpsAgent = createHttpsAgent();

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
                httpsAgent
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
 * Gera um identificador único para transação (txid)
 * @returns {string} - Identificador único
 */
function generateTxid() {
    const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    let result = '';
    for (let i = 0; i < 32; i++) {
        result += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return result;
}

/**
 * Cria uma cobrança no EfiBank usando variáveis de ambiente
 * @param {number} valor - Valor da cobrança
 * @param {string} descricao - Descrição da cobrança
 * @param {number} [validadeMinutos=15] - Validade da cobrança em minutos (padrão: 15)
 * @param {string} [nomeDevedor="Cliente Nebula"] - Nome do devedor (opcional, padrão: "Cliente Nebula")
 * @param {string} [cpfDevedor="33877493840"] - CPF do devedor (opcional, padrão: CPF fictício)
 * @returns {Promise<Object|null>} - Objeto com informações da cobrança
 */
async function criarCobrancaEfiBank(
    valor,
    descricao,
    validadeMinutos = 15,
    nomeDevedor = "Cliente Nebula",
    cpfDevedor = "33877493840"
) {
    try {
        const accessToken = await getEfiAccessToken();
        
        if (!accessToken) {
            console.error('Não foi possível obter o token de acesso do EfiBank');
            return null;
        }
        
        const pixKey = process.env.EFI_PIX;
        
        if (!pixKey) {
            console.error('Chave PIX do EfiBank não configurada');
            return null;
        }

        // Criar agente HTTPS com certificados das variáveis de ambiente
        const httpsAgent = createHttpsAgent();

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
                httpsAgent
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
                httpsAgent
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
 * Consulta o status de uma cobrança no EfiBank usando variáveis de ambiente
 * @param {string} txid - ID da transação
 * @returns {Promise<string|null>} - Status da cobrança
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

        // Criar agente HTTPS com certificados das variáveis de ambiente
        const httpsAgent = createHttpsAgent();

        console.log(`[EFI] Fazendo requisição para: https://api-pix.gerencianet.com.br/v2/cob/${txid}`);

        // Consultar cobrança
        const response = await axios.get(
            `https://api-pix.gerencianet.com.br/v2/cob/${txid}`,
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`
                },
                httpsAgent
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
 * Obtém informações completas de uma cobrança incluindo QR Code usando variáveis de ambiente
 * @param {string} txid - ID da transação
 * @returns {Promise<Object|null>} - Dados completos da cobrança com QR Code
 */
async function obterCobranca(txid) {
    try {
        const accessToken = await getEfiAccessToken();
        
        if (!accessToken) {
            console.error('Não foi possível obter o token de acesso do EfiBank');
            return null;
        }

        // Criar agente HTTPS com certificados das variáveis de ambiente
        const httpsAgent = createHttpsAgent();

        // Consultar cobrança
        const response = await axios.get(
            `https://api-pix.gerencianet.com.br/v2/cob/${txid}`,
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`
                },
                httpsAgent
            }
        );

        const cobrancaData = response.data;

        // Se a cobrança tem um loc.id, obter o QR Code
        if (cobrancaData && cobrancaData.loc && cobrancaData.loc.id) {
            try {
                const qrCodeResponse = await axios.get(
                    `https://api-pix.gerencianet.com.br/v2/loc/${cobrancaData.loc.id}/qrcode`,
                    {
                        headers: {
                            'Authorization': `Bearer ${accessToken}`
                        },
                        httpsAgent
                    }
                );

                if (qrCodeResponse.data && qrCodeResponse.data.imagemQrcode) {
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
                    
                    // Adicionar o QR Code aos dados da cobrança
                    cobrancaData.qrCodeImage = qrCodeBase64;
                }
            } catch (qrError) {
                console.error('Erro ao obter QR Code:', qrError.response?.data || qrError.message);
            }
        }

        return cobrancaData;
    } catch (error) {
        console.error('Erro ao obter cobrança:', error.response?.data || error.message);
        return null;
    }
}

/**
 * Consulta o saldo disponível na conta EfiBank usando variáveis de ambiente
 * @param {boolean} [bloqueios=false] - Se deve incluir saldos bloqueados (padrão: false)
 * @returns {Promise<Object|null>} - Objeto com informações do saldo
 */
async function consultarSaldoEfiBank(bloqueios = false) {
    try {
        const accessToken = await getEfiAccessToken();
        
        if (!accessToken) {
            console.error('Não foi possível obter o token de acesso do EfiBank');
            return null;
        }

        // Criar agente HTTPS com certificados das variáveis de ambiente
        const httpsAgent = createHttpsAgent();

        // Fazer requisição para consultar saldo
        const response = await axios.get(
            `https://pix.api.efipay.com.br/v2/gn/saldo?bloqueios=${bloqueios}`,
            {
                headers: {
                    'Authorization': `Bearer ${accessToken}`,
                    'Content-Type': 'application/json'
                },
                httpsAgent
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

// Exportações CommonJS
module.exports = {
    getEfiAccessToken,
    criarCobrancaEfiBank,
    consultarStatusCobranca,
    obterCobranca,
    consultarSaldoEfiBank
};