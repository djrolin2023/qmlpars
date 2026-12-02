// AI 功能统一入口。所有功能默认关闭，由系统设置中的开关控制。
module.exports = {
  checkImageQuality: require('./quality').checkImageQuality,
  preprocessForOcr: require('./preprocess').preprocessForOcr,
  assistantAnswer: require('./llm').assistantAnswer,
  localAnswer: require('./llm').localAnswer,
  isLlmConfigured: require('./llm').isConfigured,
  hasLlmCredentials: require('./llm').hasCredentials,
  recognizeAttributes: require('./vehicleAttr').recognizeAttributes
}
