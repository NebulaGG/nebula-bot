/**
 * Utilitários para sanitização e validação de nomes
 */

/**
 * Sanitiza um nome de usuário do Discord para uso em recursos do Azure
 * @param {string} username - Nome de usuário do Discord
 * @param {number} maxLength - Comprimento máximo (padrão: 15)
 * @returns {string} Nome sanitizado
 */
function sanitizeDiscordUsername(username, maxLength = 15) {
    if (!username || typeof username !== 'string') {
        return 'user';
    }
    
    return username
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '') // Remove caracteres especiais
        .substring(0, maxLength) // Limita o tamanho
        || 'user'; // Fallback se o resultado for vazio
}

/**
 * Gera um nome único adicionando timestamp se necessário
 * @param {string} baseName - Nome base
 * @param {boolean} addTimestamp - Se deve adicionar timestamp
 * @returns {string} Nome único
 */
function generateUniqueName(baseName, addTimestamp = false) {
    if (addTimestamp) {
        const timestamp = Date.now().toString().slice(-6); // Últimos 6 dígitos
        return `${baseName}-${timestamp}`;
    }
    return baseName;
}

/**
 * Valida se um nome está em conformidade com as regras básicas do Azure
 * @param {string} name - Nome a ser validado
 * @returns {boolean} True se válido
 */
function isValidAzureName(name) {
    if (!name || typeof name !== 'string') {
        return false;
    }
    
    // Regras básicas: deve começar e terminar com alfanumérico
    const basicPattern = /^[a-zA-Z0-9][a-zA-Z0-9\-_.]*[a-zA-Z0-9]$/;
    
    // Para nomes de 1 caractere, apenas alfanumérico
    if (name.length === 1) {
        return /^[a-zA-Z0-9]$/.test(name);
    }
    
    return basicPattern.test(name);
}

module.exports = {
    sanitizeDiscordUsername,
    generateUniqueName,
    isValidAzureName
};