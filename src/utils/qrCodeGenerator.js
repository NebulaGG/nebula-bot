const QRCodeStyling = require('qr-code-styling');

/**
 * Gera um QR Code personalizado com a logo da Nebula
 * @param {string} data - Dados para o QR Code (código PIX)
 * @param {number} [size=300] - Tamanho do QR Code (padrão: 300)
 * @returns {Promise<string>} - QR Code em base64
 */
async function generateCustomQRCode(data, size = 300) {
    try {
        // Verificar se estamos no ambiente do navegador
        if (typeof window === 'undefined') {
            // Ambiente servidor - gerar QR code com logo usando Canvas
            const QRCode = require('qrcode');
            const { createCanvas, loadImage } = require('canvas');
            const fs = require('fs');
            const path = require('path');
            
            // Gerar QR code base
            const canvas = createCanvas(size, size);
            const ctx = canvas.getContext('2d');
            
            // Gerar QR code no canvas
            await QRCode.toCanvas(canvas, data, {
                width: size,
                margin: 2,
                color: {
                    dark: '#000000',
                    light: '#ffffff'
                }
            });
            
            try {
                // Carregar e adicionar a logo
                const logoPath = path.join(process.cwd(), 'public', 'Favicon.png');
                if (fs.existsSync(logoPath)) {
                    const logo = await loadImage(logoPath);
                    
                    // Calcular posição e tamanho da logo (aumentado para 30%)
                    const logoSize = size * 0.3; // 30% do tamanho do QR code
                    const logoX = (size - logoSize) / 2;
                    const logoY = (size - logoSize) / 2;
                    
                    // Desenhar fundo branco circular moderno com sombra
                    const radius = logoSize / 2 + 8;
                    
                    // Sombra
                    ctx.shadowColor = 'rgba(0, 0, 0, 0.2)';
                    ctx.shadowBlur = 10;
                    ctx.shadowOffsetX = 2;
                    ctx.shadowOffsetY = 2;
                    
                    ctx.fillStyle = '#ffffff';
                    ctx.beginPath();
                    ctx.arc(size / 2, size / 2, radius, 0, 2 * Math.PI);
                    ctx.fill();
                    
                    // Reset shadow
                    ctx.shadowColor = 'transparent';
                    ctx.shadowBlur = 0;
                    ctx.shadowOffsetX = 0;
                    ctx.shadowOffsetY = 0;
                    
                    // Desenhar borda moderna
                    ctx.strokeStyle = '#f0f0f0';
                    ctx.lineWidth = 2;
                    ctx.beginPath();
                    ctx.arc(size / 2, size / 2, radius, 0, 2 * Math.PI);
                    ctx.stroke();
                    
                    // Desenhar a logo
                    ctx.drawImage(logo, logoX, logoY, logoSize, logoSize);
                }
            } catch (logoError) {
                const errorMessage = logoError instanceof Error ? logoError.message : String(logoError);
                console.log('Logo não encontrada, usando QR code sem logo:', errorMessage);
            }
            
            // Converter para base64
            const buffer = canvas.toBuffer('image/png');
            return `data:image/png;base64,${buffer.toString('base64')}`;
        }
        
        // Configuração do QR Code personalizado moderno para o navegador
        const qrCode = new QRCodeStyling({
            width: size,
            height: size,
            type: "canvas",
            data: data,
            image: "/Favicon.png", // Caminho relativo para a logo
            dotsOptions: {
                color: "#1a1a1a",
                type: "extra-rounded",
                gradient: {
                    type: "linear",
                    rotation: 0,
                    colorStops: [
                        { offset: 0, color: "#000000" },
                        { offset: 1, color: "#333333" }
                    ]
                }
            },
            cornersSquareOptions: {
                color: "#000000",
                type: "extra-rounded"
            },
            cornersDotOptions: {
                color: "#000000",
                type: "dot"
            },
            backgroundOptions: {
                color: "#ffffff",
                gradient: {
                    type: "radial",
                    rotation: 0,
                    colorStops: [
                        { offset: 0, color: "#ffffff" },
                        { offset: 1, color: "#f8f9fa" }
                    ]
                }
            },
            imageOptions: {
                crossOrigin: "anonymous",
                margin: 8,
                imageSize: 0.4,
                hideBackgroundDots: true
            }
        });

        // Gerar o QR Code como canvas
        const canvas = await qrCode.getRawData('png');
        
        if (!canvas) {
            throw new Error('Falha ao gerar QR Code');
        }

        // Converter para base64
        let base64;
        if (canvas instanceof Buffer) {
            base64 = canvas.toString('base64');
        } else if (canvas instanceof Blob) {
            const arrayBuffer = await canvas.arrayBuffer();
            const buffer = Buffer.from(arrayBuffer);
            base64 = buffer.toString('base64');
        } else {
            // Se for Uint8Array ou outro tipo
            const buffer = Buffer.from(canvas);
            base64 = buffer.toString('base64');
        }
        
        return `data:image/png;base64,${base64}`;
        
    } catch (error) {
        console.error('Erro ao gerar QR Code personalizado:', error);
        // Fallback: retornar dados originais se houver erro
        throw error;
    }
}

// Exportação CommonJS
module.exports = {
    generateCustomQRCode
};