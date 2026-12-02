function initSettings() {
  const API = '/api/admin/settings'
  const toast = window.toast || ((m) => { const t = document.getElementById('toast'); t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2000) })

  // 字段分类（与后端 SETTING_FIELDS 对应）
  const GROUPS = {
    site: ['BASE_URL', 'COMPANY_NAME'],
    icp: ['ICP_NO', 'POLICE_NO'],
    img: ['LOGO_URL', 'LOGO_ICON_URL', 'LOGO_HORIZONTAL_URL', 'LOGO_VERTICAL_URL'],
    ocr: ['BAIDU_API_KEY', 'BAIDU_SECRET_KEY', 'TENCENT_SECRET_ID', 'TENCENT_SECRET_KEY',
          'ALIYUN_ACCESS_KEY_ID', 'ALIYUN_ACCESS_KEY_SECRET', 'ALIYUN_REGION',
          'HUAWEI_AK', 'HUAWEI_SK', 'HUAWEI_PROJECT_ID', 'HUAWEI_REGION',
          'CUSTOM_OCR_URL', 'CUSTOM_OCR_METHOD', 'CUSTOM_OCR_HEADERS', 'CUSTOM_OCR_BODY_TEMPLATE',           'CUSTOM_OCR_PLATE_FIELD', 'CUSTOM_OCR_CONFIDENCE_FIELD', 'CUSTOM_OCR_COLOR_FIELD'],
  ai: ['AI_QUALITY_ENABLED', 'AI_QUALITY_MIN_SHARPNESS', 'AI_QUALITY_MAX_OVEREXPOSE', 'AI_QUALITY_MIN_BRIGHTNESS',
       'AI_PREPROCESS_ENABLED', 'AI_PREPROCESS_AUTOCONTRAST', 'AI_PREPROCESS_SHARPEN', 'AI_PREPROCESS_CROP',
       'AI_LLM_ENABLED', 'AI_LLM_API_URL', 'AI_LLM_API_KEY', 'AI_LLM_MODEL', 'AI_LLM_TIMEOUT', 'AI_ATTR_ENABLED']
  }
  const LABELS = {
    BASE_URL: '系统对外地址（BASE_URL）',
    COMPANY_NAME: '公司名称',
    ICP_NO: 'ICP 备案号',
    POLICE_NO: '公安备案号',
    POLICE_URL: '公安备案链接',
    LOGO_URL: '站点 LOGO',
    LOGO_ICON_URL: 'LOGO-纯图标（菜单/页脚）',
    LOGO_HORIZONTAL_URL: 'LOGO-横版（图标+公司名）',
    LOGO_VERTICAL_URL: 'LOGO-竖版（图标在上+公司名）',
    BAIDU_API_KEY: '百度 OCR API Key',
    BAIDU_SECRET_KEY: '百度 OCR Secret Key',
    TENCENT_SECRET_ID: '腾讯云 SecretId',
    TENCENT_SECRET_KEY: '腾讯云 SecretKey',
    ALIYUN_ACCESS_KEY_ID: '阿里云 AccessKeyId',
    ALIYUN_ACCESS_KEY_SECRET: '阿里云 AccessKeySecret',
    ALIYUN_REGION: '阿里云 Region',
    HUAWEI_AK: '华为云 Ak',
    HUAWEI_SK: '华为云 Sk',
    HUAWEI_PROJECT_ID: '华为云 ProjectId',
    HUAWEI_REGION: '华为云 Region',
    CUSTOM_OCR_URL: '自定义 OCR 接口 URL',
    CUSTOM_OCR_METHOD: '自定义 OCR 请求方法',
    CUSTOM_OCR_HEADERS: '自定义 OCR 请求头（JSON）',
    CUSTOM_OCR_BODY_TEMPLATE: '自定义 OCR 请求体模板',
    CUSTOM_OCR_PLATE_FIELD: '自定义 OCR 车牌字段',
    CUSTOM_OCR_CONFIDENCE_FIELD: '自定义 OCR 置信度字段',
    CUSTOM_OCR_COLOR_FIELD: '自定义 OCR 颜色字段',
    AI_QUALITY_ENABLED: '图像质检（1=开启，0=关闭）',
    AI_QUALITY_MIN_SHARPNESS: '质检：最低清晰度（越大越严格）',
    AI_QUALITY_MAX_OVEREXPOSE: '质检：过曝占比上限（0~1）',
    AI_QUALITY_MIN_BRIGHTNESS: '质检：最低亮度（0~1）',
    AI_PREPROCESS_ENABLED: '识别增强（1=开启，0=关闭）',
    AI_PREPROCESS_AUTOCONTRAST: '预处理：自动对比度（1=开启）',
    AI_PREPROCESS_SHARPEN: '预处理：锐化（1=开启）',
    AI_PREPROCESS_CROP: '预处理：裁剪区域（left,top,宽,高，百分比）',
    AI_LLM_ENABLED: 'AI 助手（1=开启，0=关闭）',
    AI_LLM_API_URL: '大模型接口地址（OpenAI 兼容）',
    AI_LLM_API_KEY: '大模型 API Key',
    AI_LLM_MODEL: '大模型名称',
    AI_LLM_TIMEOUT: '大模型超时（毫秒）',
    AI_ATTR_ENABLED: '车辆属性识别（1=开启，0=关闭）'
  }
  const PLACEHOLDERS = {
    BASE_URL: 'https://car.example.com（APP 打包自动读取此地址）',
    COMPANY_NAME: '如：乾明车牌识别系统 / XX公司',
    ICP_NO: '如：粤ICP备XXXXXXXX号',
    POLICE_NO: '如：粤公网安备XXXXXXXX号',
    POLICE_URL: 'https://beian.mps.gov.cn/#/query/webSearch',
    BAIDU_API_KEY: '百度智能云 OCR 应用的 API Key',
    BAIDU_SECRET_KEY: '百度智能云 OCR 应用的 Secret Key',
    TENCENT_SECRET_ID: '腾讯云账号 SecretId',
    TENCENT_SECRET_KEY: '腾讯云账号 SecretKey',
    ALIYUN_ACCESS_KEY_ID: '阿里云 AccessKeyId',
    ALIYUN_ACCESS_KEY_SECRET: '阿里云 AccessKeySecret',
    ALIYUN_REGION: 'cn-shanghai',
    HUAWEI_AK: '华为云 Ak',
    HUAWEI_SK: '华为云 Sk',
    HUAWEI_PROJECT_ID: '华为云 ProjectId',
    HUAWEI_REGION: 'cn-north-4',
    CUSTOM_OCR_URL: 'https://your-api.com/recognize',
    CUSTOM_OCR_METHOD: 'POST',
    CUSTOM_OCR_HEADERS: '{"Authorization":"Bearer xxx"}',
    CUSTOM_OCR_BODY_TEMPLATE: '{"image":"{{base64}}"}',
    CUSTOM_OCR_PLATE_FIELD: 'plateNo',
    CUSTOM_OCR_CONFIDENCE_FIELD: 'confidence',
    CUSTOM_OCR_COLOR_FIELD: 'color',
    AI_QUALITY_ENABLED: '',
    AI_QUALITY_MIN_SHARPNESS: '40',
    AI_QUALITY_MAX_OVEREXPOSE: '0.35',
    AI_QUALITY_MIN_BRIGHTNESS: '0.05',
    AI_PREPROCESS_ENABLED: '',
    AI_PREPROCESS_AUTOCONTRAST: '1',
    AI_PREPROCESS_SHARPEN: '1',
    AI_PREPROCESS_CROP: '留空不裁剪；例：0,45,100,55 表示只保留下方 55%',
    AI_LLM_ENABLED: '',
    AI_LLM_API_URL: 'https://api.deepseek.com/v1/chat/completions',
    AI_LLM_API_KEY: '留空则不修改已保存的密钥',
    AI_LLM_MODEL: 'deepseek-chat',
    AI_LLM_TIMEOUT: '20000',
    AI_ATTR_ENABLED: ''
  }
  const allKeys = [...GROUPS.site, ...GROUPS.icp, ...GROUPS.img, ...GROUPS.ocr, ...GROUPS.ai]

  // ===== AI 设置专用控件配置 =====
  // 开关类 → 下拉"开启 / 关闭"
  const AI_SWITCH_KEYS = new Set(['AI_QUALITY_ENABLED', 'AI_PREPROCESS_ENABLED', 'AI_PREPROCESS_AUTOCONTRAST',
    'AI_PREPROCESS_SHARPEN', 'AI_LLM_ENABLED', 'AI_ATTR_ENABLED'])
  // 数值类 → 滑块（min/max/step）
  const AI_SLIDERS = {
    AI_QUALITY_MIN_SHARPNESS: { min: 0, max: 200, step: 1, unit: '' },
    AI_QUALITY_MAX_OVEREXPOSE: { min: 0, max: 1, step: 0.01, unit: '' },
    AI_QUALITY_MIN_BRIGHTNESS: { min: 0, max: 1, step: 0.01, unit: '' }
  }
  // 大模型接口地址预置（最后一项"自定义"）
  const LLM_URL_PRESETS = [
    { label: 'DeepSeek', value: 'https://api.deepseek.com/v1/chat/completions' },
    { label: '通义千问（兼容模式）', value: 'https://dashscope.aliyuncs.com/compatible-mode/v1/chat/completions' },
    { label: '智谱 GLM', value: 'https://open.bigmodel.cn/api/paas/v4/chat/completions' },
    { label: 'Moonshot Kimi', value: 'https://api.moonshot.cn/v1/chat/completions' },
    { label: 'OpenAI', value: 'https://api.openai.com/v1/chat/completions' }
  ]
  // 大模型名称预置（与地址联动，最后一项"自定义"）
  // vision=true 表示支持图片输入（车辆属性识别必须用视觉模型）；free=true 表示有免费额度
  const LLM_MODEL_PRESETS = [
    { label: 'DeepSeek Chat（文本·有免费额度）', value: 'deepseek-chat', url: 'api.deepseek.com', vision: false, free: true },
    { label: 'DeepSeek Reasoner（文本·有免费额度）', value: 'deepseek-reasoner', url: 'api.deepseek.com', vision: false, free: true },
    { label: '通义千问 Plus（文本·有免费额度）', value: 'qwen-plus', url: 'dashscope.aliyuncs.com', vision: false, free: true },
    { label: '通义千问 Max（文本·有免费额度）', value: 'qwen-max', url: 'dashscope.aliyuncs.com', vision: false, free: true },
    { label: '通义千问 VL Plus（视觉·有免费额度）', value: 'qwen-vl-plus', url: 'dashscope.aliyuncs.com', vision: true, free: true },
    { label: '通义千问 VL Max（视觉·有免费额度）', value: 'qwen-vl-max', url: 'dashscope.aliyuncs.com', vision: true, free: true },
    { label: '智谱 GLM-4 Flash（文本·免费）', value: 'glm-4-flash', url: 'open.bigmodel.cn', vision: false, free: true },
    { label: '智谱 GLM-4（文本·有免费额度）', value: 'glm-4', url: 'open.bigmodel.cn', vision: false, free: true },
    { label: '智谱 GLM-4V Flash（视觉·免费）', value: 'glm-4v-flash', url: 'open.bigmodel.cn', vision: true, free: true },
    { label: 'Moonshot v1-8K（文本·有免费额度）', value: 'moonshot-v1-8k', url: 'api.moonshot.cn', vision: false, free: true },
    { label: 'OpenAI GPT-4o mini（文本+视觉·付费）', value: 'gpt-4o-mini', url: 'api.openai.com', vision: true, free: false },
    { label: 'OpenAI GPT-4o（文本+视觉·付费）', value: 'gpt-4o', url: 'api.openai.com', vision: true, free: false }
  ]
  const CUSTOM = '__custom__'

  const store = {} // key -> {value, secret, image}

  let uploaded = {} // image key -> 已上传的 url（pending）

  async function load() {
    const j = await api(API)
    if (!j.success) return
    for (const f of (j.data || [])) {
      store[f.key] = { value: f.value || '', secret: !!f.secret, image: !!f.image }
    }
    renderAll()
  }

  function fieldHtml(key) {
    const s = store[key] || { value: '', secret: false }
    const label = LABELS[key] || key
    const ph = PLACEHOLDERS[key] || ''
    const hint = s.secret ? '<div class="hint">留空则不修改</div>' : ''

    // 1) 开关类 → 下拉 开启 / 关闭
    if (AI_SWITCH_KEYS.has(key)) {
      const on = (s.value === '1' || String(s.value).toLowerCase() === 'true')
      const input = `<select data-key="${key}" class="ai-select">
        <option value="0" ${on ? '' : 'selected'}>关闭</option>
        <option value="1" ${on ? 'selected' : ''}>开启</option>
      </select>`
      const extra = key === 'AI_ATTR_ENABLED'
        ? '<div class="hint" id="attr-vision-hint">注意：车辆属性识别需要支持图片输入的<b>视觉模型</b>（如 qwen-vl-plus / glm-4v-flash / gpt-4o）。纯文本模型无法识别图片。</div>'
        : ''
      return `<div class="form-row"><label>${label}</label>${input}${extra}</div>`
    }

    // 2) 数值类 → 滑块 + 实时数值显示
    if (AI_SLIDERS[key]) {
      const cfg = AI_SLIDERS[key]
      const num = Number(s.value) || 0
      const val = Math.min(cfg.max, Math.max(cfg.min, num))
      const input = `<div class="ai-slider-row">
        <input type="range" data-key="${key}" class="ai-slider" min="${cfg.min}" max="${cfg.max}" step="${cfg.step}" value="${val}">
        <span class="ai-slider-val" data-val-for="${key}">${val}${cfg.unit}</span>
      </div>`
      return `<div class="form-row"><label>${label}</label>${input}<div class="hint">拖动滑块调整（${cfg.min} ~ ${cfg.max}）</div></div>`
    }

    // 3) 大模型接口地址 → 下拉预置 + 自定义
    if (key === 'AI_LLM_API_URL') {
      const matched = LLM_URL_PRESETS.find(p => p.value === s.value)
      const sel = matched ? matched.value : (s.value ? CUSTOM : '')
      const opts = LLM_URL_PRESETS.map(p => `<option value="${escapeAttr(p.value)}" ${sel === p.value ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')
      const input = `<select data-key="${key}" class="ai-select" data-preset-select="url">
        <option value="" ${sel === '' ? 'selected' : ''}>— 请选择 —</option>
        ${opts}
        <option value="${CUSTOM}" ${sel === CUSTOM ? 'selected' : ''}>自定义</option>
      </select>
      <input type="text" class="ai-custom-input" data-custom-for="${key}" value="${sel === CUSTOM ? escapeAttr(s.value) : ''}" placeholder="${ph}" style="${sel === CUSTOM ? '' : 'display:none'}">`
      return `<div class="form-row"><label>${label}</label>${input}</div>`
    }

    // 4) 大模型名称 → 下拉预置 + 自定义（按已选接口地址过滤）
    if (key === 'AI_LLM_MODEL') {
      const matched = LLM_MODEL_PRESETS.find(p => p.value === s.value)
      const sel = matched ? matched.value : (s.value ? CUSTOM : '')
      const opts = LLM_MODEL_PRESETS.map(p => `<option value="${escapeAttr(p.value)}" data-url="${escapeAttr(p.url)}" data-vision="${p.vision ? '1' : '0'}" ${sel === p.value ? 'selected' : ''}>${escapeHtml(p.label)}</option>`).join('')
      const input = `<select data-key="${key}" class="ai-select" data-preset-select="model">
        <option value="" ${sel === '' ? 'selected' : ''}>— 请选择 —</option>
        ${opts}
        <option value="${CUSTOM}" ${sel === CUSTOM ? 'selected' : ''}>自定义</option>
      </select>
      <input type="text" class="ai-custom-input" data-custom-for="${key}" value="${sel === CUSTOM ? escapeAttr(s.value) : ''}" placeholder="${ph}" style="${sel === CUSTOM ? '' : 'display:none'}">`
      return `<div class="form-row"><label>${label}</label>${input}</div>`
    }

    const isLong = /_BODY_TEMPLATE$|_HEADERS$/.test(key)
    const input = isLong
      ? `<textarea data-key="${key}" rows="3" placeholder="${ph}">${escapeAttr(s.value)}</textarea>`
      : `<input type="text" data-key="${key}" value="${escapeAttr(s.value)}" placeholder="${ph}">`
    const labelHtml = key === 'AI_LLM_API_KEY'
      ? `${label}<span class="ai-key-help" id="llm-key-help">如何申请？</span>`
      : label
    return `<div class="form-row">
      <label>${labelHtml}</label>
      ${input}
      ${hint}
    </div>`
  }

  function renderAll() {
    document.getElementById('site-fields').innerHTML = GROUPS.site.map(fieldHtml).join('')
    document.getElementById('icp-fields').innerHTML = GROUPS.icp.map(fieldHtml).join('')
    document.getElementById('ai-fields').innerHTML = GROUPS.ai.map(fieldHtml).join('')
    bindAiControls()
    renderOcrPanel()
    renderImg()
  }

  // AI 设置控件交互：滑块实时值、预置下拉切换、接口地址联动模型列表
  function bindAiControls() {
    const wrap = document.getElementById('ai-fields')
    if (!wrap) return

    // 滑块实时显示数值
    wrap.querySelectorAll('input.ai-slider').forEach(el => {
      const key = el.getAttribute('data-key')
      const cfg = AI_SLIDERS[key]
      const out = wrap.querySelector(`[data-val-for="${key}"]`)
      const update = () => { if (out) out.textContent = el.value + (cfg ? cfg.unit : '') }
      el.addEventListener('input', update)
      update()
    })

    // 预置下拉：选"自定义"才显示输入框；接口地址变化时联动过滤模型下拉
    wrap.querySelectorAll('select[data-preset-select]').forEach(sel => {
      const kind = sel.getAttribute('data-preset-select')
      const customEl = wrap.querySelector(`input[data-custom-for="${sel.getAttribute('data-key')}"]`)
      const sync = () => {
        if (!customEl) return
        customEl.style.display = (sel.value === CUSTOM) ? '' : 'none'
      }
      sel.addEventListener('change', () => {
        sync()
        if (kind === 'url') syncModelOptions()
        checkVisionCompat()
      })
      sync()
    })
    // 模型下拉变化时也检查视觉兼容性
    const modelSel = wrap.querySelector('select[data-key="AI_LLM_MODEL"]')
    if (modelSel) modelSel.addEventListener('change', checkVisionCompat)
    const attrSel = wrap.querySelector('select[data-key="AI_ATTR_ENABLED"]')
    if (attrSel) attrSel.addEventListener('change', checkVisionCompat)
    syncModelOptions()
    checkVisionCompat()
  }

  // 车辆属性识别开启时，若当前模型不支持视觉则给出警告
  function checkVisionCompat() {
    const wrap = document.getElementById('ai-fields')
    if (!wrap) return
    const hint = document.getElementById('attr-vision-hint')
    if (!hint) return
    const attrSel = wrap.querySelector('select[data-key="AI_ATTR_ENABLED"]')
    const modelSel = wrap.querySelector('select[data-key="AI_LLM_MODEL"]')
    if (!attrSel || !modelSel) return
    if (attrSel.value !== '1') {
      hint.style.color = ''
      hint.innerHTML = '注意：车辆属性识别需要支持图片输入的<b>视觉模型</b>（如 qwen-vl-plus / glm-4v-flash / gpt-4o）。纯文本模型无法识别图片。'
      return
    }
    const opt = modelSel.options[modelSel.selectedIndex]
    const isVision = opt && opt.getAttribute('data-vision') === '1'
    if (opt && opt.value === CUSTOM) {
      hint.style.color = '#fcd34d'
      hint.innerHTML = '自定义模型：请确认所选模型<b>支持图片输入</b>，否则车辆属性识别将不会生效。'
    } else if (isVision) {
      hint.style.color = '#34d399'
      hint.innerHTML = '当前模型支持图片输入，车辆属性识别可用。'
    } else {
      hint.style.color = '#f87171'
      hint.innerHTML = '警告：当前模型是<b>纯文本模型</b>，不支持图片输入！车辆属性识别不会生效。请改用视觉模型（如 qwen-vl-plus / glm-4v-flash / gpt-4o）。'
    }
  }

  // 根据已选接口地址，联动过滤模型下拉（只显示匹配的预置模型；自定义/未选则显示全部）
  function syncModelOptions() {
    const wrap = document.getElementById('ai-fields')
    if (!wrap) return
    const urlSel = wrap.querySelector('select[data-key="AI_LLM_API_URL"]')
    const modelSel = wrap.querySelector('select[data-key="AI_LLM_MODEL"]')
    if (!urlSel || !modelSel) return
    const url = urlSel.value === CUSTOM
      ? (wrap.querySelector('input[data-custom-for="AI_LLM_API_URL"]') || {}).value || ''
      : urlSel.value
    const current = modelSel.value
    modelSel.querySelectorAll('option[data-url]').forEach(opt => {
      const match = url && opt.getAttribute('data-url') && url.indexOf(opt.getAttribute('data-url')) >= 0
      opt.style.display = (!url || match) ? '' : 'none'
      // 被隐藏且当前选中的选项，切换为第一项可见预置
      if (!match && current === opt.value && url) {
        const first = Array.from(modelSel.querySelectorAll('option[data-url]')).find(o => o.style.display !== 'none')
        if (first) modelSel.value = first.value
      }
    })
  }

  function renderImg() {
    const grid = document.getElementById('img-grid')
    grid.innerHTML = GROUPS.img.map(key => {
      const cur = uploaded[key] !== undefined ? uploaded[key] : (store[key] ? store[key].value : '')
      // 安全：URL 来自后台配置，转义后再写入 HTML，防止存储型 XSS
      const safeCur = /^https?:\/\//i.test(String(cur)) || String(cur).startsWith('/') ? String(cur) : ''
      const body = safeCur
        ? `<div class="photo-done"><img src="${escapeAttr(safeCur)}" alt=""><button class="photo-remove" data-rm="${key}">×</button></div>`
        : `<div class="photo-placeholder">点击 / 拖拽 / 粘贴上传</div>`
      return `<div class="set-card">
        <div class="card-title">${LABELS[key] || key}</div>
        <div class="photo-box" data-img="${key}">${body}</div>
        <div class="img-key">${escapeHtml(safeCur || cur || '未设置')}</div>
      </div>`
    }).join('')
    grid.querySelectorAll('.photo-box').forEach(box => {
      const key = box.getAttribute('data-img')
      box.addEventListener('click', () => pickImage(key))
      box.addEventListener('dragover', e => { e.preventDefault(); box.classList.add('drag') })
      box.addEventListener('dragleave', () => box.classList.remove('drag'))
      box.addEventListener('drop', e => {
        e.preventDefault(); box.classList.remove('drag')
        const f = e.dataTransfer.files && e.dataTransfer.files[0]
        if (f) uploadImage(key, f)
      })
    })
    grid.querySelectorAll('.photo-remove').forEach(b => {
      b.addEventListener('click', e => {
        e.stopPropagation()
        const key = b.getAttribute('data-rm')
        uploaded[key] = ''
        renderImg()
      })
    })
  }

  function pickImage(key) {
    const inp = document.createElement('input')
    inp.type = 'file'; inp.accept = 'image/*'
    inp.onchange = () => { if (inp.files[0]) uploadImage(key, inp.files[0]) }
    inp.click()
  }

  async function uploadImage(key, file) {
    const box = document.querySelector(`.photo-box[data-img="${key}"]`)
    if (box) box.innerHTML = '<div class="photo-loading">上传中…</div>'
    const fd = new FormData()
    fd.append('image', file)
    try {
      const r = await api('/api/admin/upload', { method: 'POST', body: fd, noJson: true })
      if (!r.success) throw new Error(r.message || '上传失败')
      uploaded[key] = r.url
      renderImg()
    } catch (e) {
      toast('上传失败：' + e.message)
      renderImg()
    }
  }

  function collect(keys) {
    const obj = {}
    for (const key of keys) {
      const el = document.querySelector(`input[data-key="${key}"], textarea[data-key="${key}"], select[data-key="${key}"]`)
      let v = el ? String(el.value).trim() : ''
      // 预置下拉选"自定义"时取自定义输入框的值
      if (v === CUSTOM) {
        const customEl = document.querySelector(`input[data-custom-for="${key}"]`)
        v = customEl ? customEl.value.trim() : ''
      }
      // secret 字段：值未变动（仍是后端返回的脱敏值）或留空 → 不提交，保留原值
      const s = store[key]
      if (s && s.secret && (v === s.value || v === '')) v = ''
      obj[key] = v
    }
    return obj
  }

  // OCR 通道定义（标签切换，独立保存）
  let currentOcr = 'baidu'
  const OCR_CHANNELS = [
    {
      id: 'baidu', name: '百度 OCR', badge: '主通道', badgeCls: 'green',
      keys: ['BAIDU_API_KEY', 'BAIDU_SECRET_KEY'],
      tut: '<ol><li>登录 <a href="https://console.bce.baidu.com/" target="_blank" rel="noopener">百度智能云控制台</a> → 进入「文字识别」产品页。</li><li>在「应用列表」中<strong>创建应用</strong>（勾选「车牌识别」），获得 <code>API Key</code> 与 <code>Secret Key</code>。</li><li>将两值粘贴保存即可，系统自动启用。</li></ol>'
    },
    {
      id: 'tencent', name: '腾讯 OCR', badge: '备用', badgeCls: 'green',
      keys: ['TENCENT_SECRET_ID', 'TENCENT_SECRET_KEY', 'TENCENT_REGION'],
      tut: '<ol><li>登录 <a href="https://console.cloud.tencent.com/ocr" target="_blank" rel="noopener">腾讯云控制台</a> → 进入「文字识别 OCR」。</li><li>在「访问管理 → API 密钥管理」获取 <code>SecretId</code> 与 <code>SecretKey</code>。</li><li>粘贴保存后自动作为百度通道的备用。</li></ol>'
    },
    {
      id: 'aliyun', name: '阿里云 OCR', badge: '官方', badgeCls: 'blue',
      keys: ['ALIYUN_ACCESS_KEY_ID', 'ALIYUN_ACCESS_KEY_SECRET', 'ALIYUN_REGION'],
      tut: '<ol><li>登录 <a href="https://usercenter.console.aliyun.com/" target="_blank" rel="noopener">阿里云控制台</a> → 「访问控制 → 创建 AccessKey」获取 <code>AccessKeyId</code> 与 <code>AccessKeySecret</code>。</li><li>在「视觉智能开放平台」开通「文字识别 → 车牌识别」服务。</li><li>Region 默认 <code>cn-shanghai</code>，其他地域（如 cn-shenzhen）可改。</li></ol>'
    },
    {
      id: 'huawei', name: '华为云 OCR', badge: '官方', badgeCls: 'blue',
      keys: ['HUAWEI_AK', 'HUAWEI_SK', 'HUAWEI_PROJECT_ID', 'HUAWEI_REGION'],
      tut: '<ol><li>登录 <a href="https://console.huaweicloud.com/ocr" target="_blank" rel="noopener">华为云控制台</a> → 获取 <code>Ak</code> 与 <code>Sk</code>（我的凭证 → 访问密钥）。</li><li>在「我的凭证 → 项目」获取对应 Region 的 <code>ProjectId</code>。</li><li>Region 默认 <code>cn-north-4</code>（北京四）。</li></ol>'
    },
    {
      id: 'custom', name: '自定义 OCR', badge: '高级', badgeCls: 'purple',
      keys: ['CUSTOM_OCR_URL', 'CUSTOM_OCR_METHOD', 'CUSTOM_OCR_HEADERS', 'CUSTOM_OCR_BODY_TEMPLATE', 'CUSTOM_OCR_PLATE_FIELD', 'CUSTOM_OCR_CONFIDENCE_FIELD', 'CUSTOM_OCR_COLOR_FIELD'],
      tut: '<ol><li>对接自有车牌识别接口：填接口 URL、请求方法、请求头（JSON）。</li><li>请求体模板用 <code>{{base64}}</code> 占位图片 Base64；<code>{{url}}</code> 占位图片 URL。</li><li>分别填写返回结果中的车牌字段、置信度字段、颜色字段名（如 <code>plateNo</code> / <code>confidence</code> / <code>color</code>）。</li></ol>'
    }
  ]

  function ocrFieldHtml(key) {
    const s = store[key] || { value: '', secret: false }
    const label = LABELS[key] || key
    const ph = PLACEHOLDERS[key] || ''
    const isLong = /_BODY_TEMPLATE$|_HEADERS$/.test(key)
    const configured = !!(s.value && s.value.trim())
    let ctrl
    if (s.secret) {
      // 当前值为后端脱敏串（含 * 或 •）时，视为已配置；默认 password 隐藏
      const masked = configured && /[•*]/.test(s.value)
      ctrl = `<div class="ocr-input-wrap">
        <input type="password" data-key="${key}" data-secret="1" data-masked="${masked ? 1 : 0}" value="${escapeAttr(s.value)}" placeholder="${ph}" autocomplete="new-password">
        <button type="button" class="ocr-eye" data-eye="${key}" data-show="0" title="显示 / 隐藏" aria-label="显示或隐藏">
          <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <g class="eye-open">
              <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/>
              <circle cx="12" cy="12" r="3"/>
            </g>
            <g class="eye-off">
              <path d="M1 12s4-7 11-7 11 7 11 7-4 7-11 7S1 12 1 12z"/>
              <circle cx="12" cy="12" r="3"/>
              <line x1="3" y1="3" x2="21" y2="21"/>
            </g>
          </svg>
        </button>
        <button type="button" class="ocr-clear" data-clear="${key}" title="清空并重填">✕</button>
      </div>`
      const hint = `<div class="hint"><span class="ocr-dot ${configured ? 'on' : 'off'}"></span>${configured ? '已配置' : '未配置'} · 留空保存表示「不修改」；点眼睛查看掩码，点 ✕ 清空后重填</div>`
      return `<div class="ocr-field">
        <label>${label}</label>
        ${ctrl}
        ${hint}
      </div>`
    }
    if (isLong) {
      ctrl = `<textarea data-key="${key}" rows="3" placeholder="${ph}">${escapeAttr(s.value)}</textarea>`
    } else {
      ctrl = `<input type="text" data-key="${key}" value="${escapeAttr(s.value)}" placeholder="${ph}">`
    }
    return `<div class="ocr-field">
      <label>${label}</label>
      ${ctrl}
    </div>`
  }

  // Tab 标签栏 + 主通道下拉
  function renderOcrTabs(activeId) {
    const tabs = document.getElementById('ocr-tabs')
    tabs.innerHTML = OCR_CHANNELS.map(ch => {
      const enabled = ch.keys.some(k => store[k] && store[k].secret && store[k].value)
      return `<button type="button" class="ocr-tab ${ch.id === activeId ? 'active' : ''}" data-tab="${ch.id}">
        ${ch.name}<span class="ocr-dot ${enabled ? 'on' : 'off'}"></span>
      </button>`
    }).join('')
    tabs.querySelectorAll('.ocr-tab').forEach(b => {
      b.addEventListener('click', () => { currentOcr = b.getAttribute('data-tab'); renderOcrPanel() })
    })
    const main = document.getElementById('ocr-main')
    main.innerHTML = OCR_CHANNELS.map(ch => `<option value="${ch.id}">${ch.name}</option>`).join('')
    main.value = (store.OCR_MAIN_CHANNEL && store.OCR_MAIN_CHANNEL.value) || 'baidu'
    main.onchange = async () => {
      const old = main.value
      try {
        const r = await api(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ OCR_MAIN_CHANNEL: main.value }) })
        if (!r.success) throw new Error(r.message || '保存失败')
        toast('主识别通道已设为：' + (OCR_CHANNELS.find(c => c.id === main.value) || {}).name)
        await load()
      } catch (e) { toast(e.message); main.value = old }
    }
  }

  function renderOcrPanel() {
    renderOcrTabs(currentOcr)
    const ch = OCR_CHANNELS.find(c => c.id === currentOcr) || OCR_CHANNELS[0]
    const wrap = document.getElementById('ocr-cards')
    wrap.innerHTML = `<div class="ocr-card" data-ch="${ch.id}">
      <div class="ocr-card-head">
        <div class="ocr-card-title-wrap">
          <span class="ocr-card-title">${ch.name}</span>
          <span class="badge ${ch.badgeCls}">${ch.badge}</span>
        </div>
        <button type="button" class="ocr-tut-btn" data-tut="${ch.id}">配置教程 ›</button>
      </div>
      <div class="ocr-card-body">${ch.keys.map(ocrFieldHtml).join('')}</div>
      <div class="ocr-test-result" id="ocr-test-result" style="display:none"></div>
      <div class="ocr-card-foot">
        <button type="button" class="btn ghost ocr-test" data-test="${ch.id}">测试连接</button>
        <button type="button" class="btn primary ocr-save" data-save="${ch.id}">保存此通道</button>
      </div>
    </div>`

    wrap.querySelectorAll('.ocr-tut-btn').forEach(b => b.addEventListener('click', () => openOcrTut(b.getAttribute('data-tut'))))
    wrap.querySelectorAll('.ocr-save').forEach(b => b.addEventListener('click', () => {
      const c = OCR_CHANNELS.find(x => x.id === b.getAttribute('data-save')); saveOcrChannel(c, b)
    }))
    wrap.querySelectorAll('.ocr-test').forEach(b => b.addEventListener('click', () => {
      const c = OCR_CHANNELS.find(x => x.id === b.getAttribute('data-test')); testOcrChannel(c, b)
    }))
    // 眼睛切换（SVG 睁眼 / 闭眼）
    wrap.querySelectorAll('.ocr-eye').forEach(b => b.addEventListener('click', () => {
      const k = b.getAttribute('data-eye')
      const inp = wrap.querySelector(`input[data-key="${k}"]`)
      if (!inp) return
      const show = b.getAttribute('data-show') !== '1'
      inp.type = show ? 'text' : 'password'
      b.setAttribute('data-show', show ? '1' : '0')
      b.classList.toggle('showing', show)
    }))
    // 清空重填
    wrap.querySelectorAll('.ocr-clear').forEach(b => b.addEventListener('click', () => {
      const k = b.getAttribute('data-clear')
      const inp = wrap.querySelector(`input[data-key="${k}"]`)
      if (inp) { inp.value = ''; inp.type = 'text'; inp.focus() }
    }))
  }

  async function saveOcrChannel(ch, btn) {
    const old = btn.textContent; btn.disabled = true; btn.textContent = '保存中…'
    try {
      const obj = collect(ch.keys)
      const r = await api(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) })
      if (!r.success) throw new Error(r.message || '保存失败')
      toast((ch.name) + ' 已保存')
      await load() // 重新拉取，刷新脱敏值
    } catch (e) {
      toast(e.message)
    } finally { btn.disabled = false; btn.textContent = old }
  }

  async function testOcrChannel(ch, btn) {
    const old = btn.textContent
    const box = document.getElementById('ocr-test-result')
    box.style.display = 'block'
    box.className = 'ocr-test-result testing'
    box.textContent = '测试中…（使用当前已保存的凭证）'
    btn.disabled = true; btn.textContent = '测试中…'
    try {
      // 先保存再测试，确保用最新凭证
      const obj = collect(ch.keys)
      await api(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) })
      const r = await api('/api/admin/ocr-test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ channel: ch.id }) })
      if (r.ok) {
        box.className = 'ocr-test-result ok'
        box.innerHTML = '✓ <strong>连接成功</strong> · ' + escapeHtml(r.message || '凭证有效')
      } else {
        box.className = 'ocr-test-result fail'
        box.innerHTML = '✗ <strong>连接失败</strong> · ' + escapeHtml(r.message || '未知错误')
      }
    } catch (e) {
      box.className = 'ocr-test-result fail'
      box.innerHTML = '✗ <strong>连接失败</strong> · ' + escapeHtml(e.message)
    } finally { btn.disabled = false; btn.textContent = old }
  }

  // OCR 教程模态框
  const tutModal = document.getElementById('ocr-tut-modal')
  function openOcrTut(id) {
    const ch = OCR_CHANNELS.find(c => c.id === id)
    if (!ch) return
    document.getElementById('ocr-tut-title').textContent = ch.name + ' 配置教程'
    document.getElementById('ocr-tut-body').innerHTML = ch.tut
    tutModal.classList.add('show')
  }
  function closeOcrTut() { tutModal.classList.remove('show') }
  document.getElementById('ocr-tut-close').onclick = closeOcrTut
  document.getElementById('ocr-tut-ok').onclick = closeOcrTut
  tutModal.addEventListener('click', e => { if (e.target === tutModal) closeOcrTut() })

  // ===== 大模型 API Key 申请教程 =====
  const LLM_TUTORIALS = [
    {
      id: 'deepseek', name: 'DeepSeek', url: 'https://platform.deepseek.com/api_keys', model: 'deepseek-chat',
      steps: [
        '打开 <a href="https://platform.deepseek.com/api_keys" target="_blank" rel="noopener">DeepSeek 开放平台</a>，用手机号注册并登录。',
        '进入左侧「API Keys」页面，点击「创建 API Key」。',
        '填写名称后生成，立即复制完整 Key（形如 <code>sk-xxxxxxxx</code>），页面关闭后无法再次查看。',
        '回到本页：接口地址选 DeepSeek，模型选 deepseek-chat，把 Key 粘贴到「大模型 API Key」并保存。'
      ],
      free: '新用户有少量免费额度，之后按 token 计费（价格较低）；建议设置余额提醒。',
      vision: 'DeepSeek 目前<b>不提供视觉模型</b>，无法用于车辆属性识别。若需要该功能，请改用通义千问 VL / 智谱 GLM-4V / OpenAI GPT-4o。'
    },
    {
      id: 'qwen', name: '通义千问', url: 'https://dashscope.console.aliyun.com/apiKey', model: 'qwen-plus',
      steps: [
        '打开 <a href="https://dashscope.console.aliyun.com/apiKey" target="_blank" rel="noopener">阿里云百炼控制台</a>，用阿里云账号登录（未注册需先注册）。',
        '首次使用需在「开通服务」页免费开通百炼（DashScope）。',
        '进入「API-Key 管理」，点击「创建 API Key」，复制生成的 Key（形如 <code>sk-xxxxxxxx</code>）。',
        '回到本页：接口地址选「通义千问（兼容模式）」，模型按用途选择，粘贴 Key 保存。'
      ],
      free: '百炼新用户通常有免费 token 额度（有时效），日常使用基本够；具体以官网为准。',
      vision: '文字问答用 <code>qwen-plus</code> / <code>qwen-max</code>；<b>车辆属性识别</b>必须用 <code>qwen-vl-plus</code> 或 <code>qwen-vl-max</code>（视觉模型，支持图片输入）。'
    },
    {
      id: 'glm', name: '智谱 GLM', url: 'https://open.bigmodel.cn/usercenter/apikeys', model: 'glm-4',
      steps: [
        '打开 <a href="https://open.bigmodel.cn/usercenter/apikeys" target="_blank" rel="noopener">智谱开放平台</a>，注册并登录。',
        '在「API Keys」页面点击「新增 API Key」，复制生成的 Key（形如 <code>xxxxxxxx.xxxxxxxx</code>）。',
        '回到本页：接口地址选「智谱 GLM」，模型按用途选择，粘贴 Key 保存。'
      ],
      free: '<code>glm-4-flash</code> 文本模型可长期免费；其他模型新用户有免费额度。',
      vision: '文字问答用 <code>glm-4-flash</code>（免费）/ <code>glm-4</code>；<b>车辆属性识别</b>用 <code>glm-4v-flash</code>（视觉模型，可免费）。'
    },
    {
      id: 'moonshot', name: 'Moonshot Kimi', url: 'https://platform.moonshot.cn/console/api-keys', model: 'moonshot-v1-8k',
      steps: [
        '打开 <a href="https://platform.moonshot.cn/console/api-keys" target="_blank" rel="noopener">Moonshot 开放平台</a>，注册并登录。',
        '在「API Key 管理」中点击「创建」，复制生成的 Key（形如 <code>sk-xxxxxxxx</code>）。',
        '回到本页：接口地址选「Moonshot Kimi」，模型选 moonshot-v1-8k，粘贴 Key 保存。'
      ],
      free: '新用户有免费额度，之后按 token 计费；moonshot-v1-8k 是最经济档位，另有 32k / 128k 版本。若报「Not found the model or Permission denied」，说明账号尚未开通该模型或额度不足，需到控制台开通/充值。',
      vision: 'Moonshot 预置的 <code>moonshot-v1-8k</code> 是文本模型，<b>不支持车辆属性识别</b>。'
    },
    {
      id: 'openai', name: 'OpenAI', url: 'https://platform.openai.com/api-keys', model: 'gpt-4o',
      steps: [
        '打开 <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">OpenAI API Keys</a>，登录账号（需完成手机号验证）。',
        '点击「Create new secret key」，复制生成的 Key（形如 <code>sk-proj-xxxxxxxx</code>）。',
        '确保账户有可用额度（Billing → 添加付款方式或兑换额度）。',
        '回到本页：接口地址选「OpenAI」，模型选 gpt-4o 或 gpt-4o-mini，粘贴 Key 保存。'
      ],
      free: '<b>基本付费</b>，新账号可能有少量试用额度；gpt-4o-mini 较便宜。',
      vision: '<code>gpt-4o</code> 和 <code>gpt-4o-mini</code> 均支持图片输入，可用于车辆属性识别。国内网络可能无法直连，建议改用国内服务商。'
    }
  ]
  const llmTutModal = document.getElementById('llm-key-tut-modal')
  let llmTutCurrent = LLM_TUTORIALS[0].id
  function renderLlmTut() {
    const tabs = document.getElementById('llm-tut-tabs')
    const body = document.getElementById('llm-tut-body')
    if (!tabs || !body) return
    tabs.innerHTML = LLM_TUTORIALS.map(t =>
      `<button type="button" class="llm-tut-tab ${t.id === llmTutCurrent ? 'active' : ''}" data-tut="${t.id}">${t.name}</button>`
    ).join('')
    const t = LLM_TUTORIALS.find(t => t.id === llmTutCurrent) || LLM_TUTORIALS[0]
    body.innerHTML = `<h4>${t.name} API Key 申请步骤</h4><ol>${t.steps.map(s => `<li>${s}</li>`).join('')}</ol>` +
      (t.free ? `<div class="tut-note tut-free">免费额度：${t.free}</div>` : '') +
      (t.vision ? `<div class="tut-note tut-vision">模型选择：${t.vision}</div>` : '')
    tabs.querySelectorAll('.llm-tut-tab').forEach(b => {
      b.onclick = () => { llmTutCurrent = b.getAttribute('data-tut'); renderLlmTut() }
    })
  }
  function openLlmKeyTut() { renderLlmTut(); llmTutModal.classList.add('show') }
  function closeLlmKeyTut() { llmTutModal.classList.remove('show') }
  // 用事件委托绑定（"如何申请？"按钮在 renderAll 后动态生成，直接绑定会失效）
  document.addEventListener('click', e => {
    if (e.target && e.target.id === 'llm-key-help') openLlmKeyTut()
  })
  document.getElementById('llm-key-tut-close').onclick = closeLlmKeyTut
  document.getElementById('llm-key-tut-ok').onclick = closeLlmKeyTut
  llmTutModal.addEventListener('click', e => { if (e.target === llmTutModal) closeLlmKeyTut() })

  async function saveGroup(keys, btnId, msg) {
    const btn = document.getElementById(btnId)
    const old = btn.textContent; btn.disabled = true; btn.textContent = '保存中…'
    try {
      const obj = collect(keys)
      const r = await api(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) })
      if (!r.success) throw new Error(r.message || '保存失败')
      toast(msg || '已保存')
      await load()
    } catch (e) {
      toast(e.message)
    } finally { btn.disabled = false; btn.textContent = old }
  }

  document.getElementById('save-site').onclick = () => saveGroup(GROUPS.site, 'save-site', '站点信息已保存')
  document.getElementById('save-info').onclick = () => saveGroup(GROUPS.icp, 'save-info', '备案信息已保存')
  document.getElementById('save-ai').onclick = () => saveGroup(GROUPS.ai, 'save-ai', 'AI 设置已保存（即时生效）')
  document.getElementById('save-img').onclick = async () => {
    const btn = document.getElementById('save-img'); const old = btn.textContent; btn.disabled = true; btn.textContent = '保存中…'
    try {
      const obj = {}
      for (const key of GROUPS.img) obj[key] = uploaded[key] !== undefined ? uploaded[key] : (store[key] ? store[key].value : '')
      const r = await api(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(obj) })
      if (!r.success) throw new Error(r.message || '保存失败')
      toast('图片设置已保存')
      await load()
    } catch (e) { toast(e.message) } finally { btn.disabled = false; btn.textContent = old }
  }
  // 左侧导航切换
  const nav = document.getElementById('set-nav')
  nav.addEventListener('click', e => {
    const item = e.target.closest('.nav-item')
    if (!item) return
    const tab = item.getAttribute('data-tab')
    nav.querySelectorAll('.nav-item').forEach(n => n.classList.remove('active'))
    item.classList.add('active')
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.getAttribute('data-panel') === tab))
  })

  load()
}

function escapeAttr(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
function escapeHtml(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
}
