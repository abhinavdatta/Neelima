'use strict';

// Localization Phase 6: the extension UI speaks the same ten languages as
// the desktop app. The active language comes from the app's own policy
// snapshot (language.get), so the popup and options pages follow the language
// the user picked in Neelima — falling back to the browser UI language and
// then to English. Translate BEFORE relying on it: these strings are
// machine-assisted, like the app's bundled tables.

(() => {
  const STRINGS = {
    en: {
      languageTitle: 'Language assistance',
      languageHint: 'Neelima can carry your language preferences into relayed conversations.',
      assistance: 'Language assistance on supported sites',
      assistanceHint: 'Off stops language handling only; tool requests and permissions are unaffected.',
      appLanguage: 'Interface language (Neelima)',
      responseMode: 'AI response language',
      preferred: 'Preferred response language',
      changeInApp: 'Change these in Neelima: About → Languages. The desktop app stays authoritative.',
      stale: 'Showing the last-known policy (Neelima unreachable).',
      policyUnavailable: 'Connect to Neelima to read the language policy.',
      'mode.match': 'Match my message',
      'mode.app': 'Application language',
      'mode.preferred': 'Preferred language'
    },
    hi: {
      languageTitle: 'भाषा सहायता',
      languageHint: 'Neelima आपकी भाषा प्राथमिकताओं को रिले की गई बातचीत तक ले जा सकता है।',
      assistance: 'समर्थित साइटों पर भाषा सहायता',
      assistanceHint: 'बंद करने पर केवल भाषा प्रबंधन रुकता है; टूल अनुरोध और अनुमतियाँ अप्रभावित रहती हैं।',
      appLanguage: 'इंटरफ़ेस भाषा (Neelima)',
      responseMode: 'AI उत्तर भाषा',
      preferred: 'पसंदीदा उत्तर भाषा',
      changeInApp: 'ये Neelima में बदलें: About → Languages। डेस्कटॉप ऐप ही अधिकारी रहता है।',
      stale: 'अंतिम ज्ञात नीति दिख रही है (Neelima पहुँच योग्य नहीं)।',
      policyUnavailable: 'भाषा नीति पढ़ने के लिए Neelima से जुड़ें।',
      'mode.match': 'मेरे संदेश से मेल खिलाएँ',
      'mode.app': 'एप्लिकेशन भाषा',
      'mode.preferred': 'पसंदीदा भाषा'
    },
    es: {
      languageTitle: 'Asistencia de idioma',
      languageHint: 'Neelima puede llevar tus preferencias de idioma a las conversaciones retransmitidas.',
      assistance: 'Asistencia de idioma en sitios compatibles',
      assistanceHint: 'Apagarla detiene solo el manejo de idioma; las solicitudes de herramientas y permisos no cambian.',
      appLanguage: 'Idioma de la interfaz (Neelima)',
      responseMode: 'Idioma de respuesta de la IA',
      preferred: 'Idioma de respuesta preferido',
      changeInApp: 'Cámbialos en Neelima: Acerca de → Idiomas. La app de escritorio manda.',
      stale: 'Mostrando la última política conocida (Neelima inalcanzable).',
      policyUnavailable: 'Conéctate a Neelima para leer la política de idioma.',
      'mode.match': 'Coincidir con mi mensaje',
      'mode.app': 'Idioma de la aplicación',
      'mode.preferred': 'Idioma preferido'
    },
    fr: {
      languageTitle: 'Assistance linguistique',
      languageHint: 'Neelima peut porter vos préférences de langue dans les conversations relayées.',
      assistance: 'Assistance linguistique sur les sites pris en charge',
      assistanceHint: 'La désactiver arrête uniquement la gestion de la langue ; outils et permissions inchangés.',
      appLanguage: 'Langue de l\u2019interface (Neelima)',
      responseMode: 'Langue de réponse de l\u2019IA',
      preferred: 'Langue de réponse préférée',
      changeInApp: 'Changez-les dans Neelima : À propos → Langues. L\u2019application de bureau reste maître.',
      stale: 'Dernière politique connue affichée (Neelima injoignable).',
      policyUnavailable: 'Connectez-vous à Neelima pour lire la politique de langue.',
      'mode.match': 'Suivre mon message',
      'mode.app': 'Langue de l\u2019application',
      'mode.preferred': 'Langue préférée'
    },
    de: {
      languageTitle: 'Sprachunterstützung',
      languageHint: 'Neelima kann Ihre Spracheinstellungen in weitergeleitete Gespräche tragen.',
      assistance: 'Sprachunterstützung auf unterstützten Seiten',
      assistanceHint: 'Aus schaltet nur die Sprachbehandlung ab; Werkzeuganfragen und Berechtigungen bleiben unverändert.',
      appLanguage: 'Oberflächensprache (Neelima)',
      responseMode: 'KI-Antwortsprache',
      preferred: 'Bevorzugte Antwortsprache',
      changeInApp: 'Änderungen in Neelima: Über → Sprachen. Die Desktop-App bleibt maßgeblich.',
      stale: 'Zuletzt bekannte Richtlinie wird gezeigt (Neelima nicht erreichbar).',
      policyUnavailable: 'Verbinden Sie Neelima, um die Sprachrichtlinie zu lesen.',
      'mode.match': 'Meiner Nachricht folgen',
      'mode.app': 'Sprache der Anwendung',
      'mode.preferred': 'Bevorzugte Sprache'
    },
    ja: {
      languageTitle: '言語サポート',
      languageHint: 'Neelima はあなたの言語設定をリレーされた会話に引き継げます。',
      assistance: '対応サイトでの言語サポート',
      assistanceHint: 'オフにすると言語処理だけが止まります。ツール要求と権限には影響しません。',
      appLanguage: 'インターフェイスの言語（Neelima）',
      responseMode: 'AI の回答言語',
      preferred: '希望する回答言語',
      changeInApp: '変更は Neelima の「このアプリについて → 言語」で。デスクトップアプリが優先です。',
      stale: '最後に把握していたポリシーを表示しています（Neelima に未接続）。',
      policyUnavailable: '言語ポリシーを読むには Neelima に接続してください。',
      'mode.match': '自分のメッセージに合わせる',
      'mode.app': 'アプリケーションの言語',
      'mode.preferred': '希望の言語'
    },
    zh: {
      languageTitle: '语言辅助',
      languageHint: 'Neelima 可以把你的语言偏好带入转发的对话。',
      assistance: '在受支持的网站上启用语言辅助',
      assistanceHint: '关闭只停止语言处理；工具请求和权限不受影响。',
      appLanguage: '界面语言（Neelima）',
      responseMode: 'AI 回答语言',
      preferred: '偏好的回答语言',
      changeInApp: '请在 Neelima 中更改：关于 → 语言。桌面应用始终为准。',
      stale: '显示的是最后已知的策略（无法连接 Neelima）。',
      policyUnavailable: '连接 Neelima 以读取语言策略。',
      'mode.match': '匹配我的消息',
      'mode.app': '应用程序语言',
      'mode.preferred': '偏好语言'
    },
    pt: {
      languageTitle: 'Assistência de idioma',
      languageHint: 'O Neelima pode levar suas preferências de idioma às conversas retransmitidas.',
      assistance: 'Assistência de idioma nos sites compatíveis',
      assistanceHint: 'Desligar para apenas o tratamento de idioma; pedidos de ferramentas e permissões não mudam.',
      appLanguage: 'Idioma da interface (Neelima)',
      responseMode: 'Idioma de resposta da IA',
      preferred: 'Idioma de resposta preferido',
      changeInApp: 'Mude no Neelima: Sobre → Idiomas. O app de desktop manda.',
      stale: 'Mostrando a última política conhecida (Neelima inalcançável).',
      policyUnavailable: 'Conecte ao Neelima para ler a política de idioma.',
      'mode.match': 'Acompanhar minha mensagem',
      'mode.app': 'Idioma do aplicativo',
      'mode.preferred': 'Idioma preferido'
    },
    ru: {
      languageTitle: 'Языковая поддержка',
      languageHint: 'Neelima может переносить ваши языковые настройки в переданные беседы.',
      assistance: 'Языковая поддержка на поддерживаемых сайтах',
      assistanceHint: 'Выключение останавливает только обработку языка; запросы инструментов и разрешения не меняются.',
      appLanguage: 'Язык интерфейса (Neelima)',
      responseMode: 'Язык ответов ИИ',
      preferred: 'Предпочитаемый язык ответов',
      changeInApp: 'Меняется в Neelima: О программе → Языки. Приложение остаётся главным.',
      stale: 'Показана последняя известная политика (Neelima недоступна).',
      policyUnavailable: 'Подключите Neelima, чтобы прочитать языковую политику.',
      'mode.match': 'Как в моём сообщении',
      'mode.app': 'Язык приложения',
      'mode.preferred': 'Предпочитаемый язык'
    },
    ar: {
      languageTitle: 'مساعدة اللغة',
      languageHint: 'يمكن أن يحمل Neelima تفضيلات لغتك إلى المحادثات المرحّلة.',
      assistance: 'مساعدة اللغة على المواقع المدعومة',
      assistanceHint: 'الإيقاف يوقف معالجة اللغة فقط؛ طلبات الأدوات والأذونات لا تتأثر.',
      appLanguage: 'لغة الواجهة (Neelima)',
      responseMode: 'لغة رد الذكاء الاصطناعي',
      preferred: 'لغة الرد المفضلة',
      changeInApp: 'غيّرها في Neelima: حول → اللغات. تطبيق سطح المكتب هو المرجع.',
      stale: 'تُعرض آخر سياسة معروفة (لا يمكن الوصول إلى Neelima).',
      policyUnavailable: 'اتصل بـ Neelima لقراءة سياسة اللغة.',
      'mode.match': 'طابق رسالتي',
      'mode.app': 'لغة التطبيق',
      'mode.preferred': 'اللغة المفضلة'
    }
  };

  function resolveLanguage(policyLanguage) {
    const candidates = [];
    if (typeof policyLanguage === 'string' && policyLanguage) candidates.push(policyLanguage.toLowerCase());
    try { candidates.push(String(navigator.language || '').toLowerCase()); } catch (_) { /* sandboxed */ }
    for (const candidate of candidates) {
      const base = candidate.split('-')[0];
      if (base && STRINGS[base]) return base;
    }
    return 'en';
  }

  function t(key, policyLanguage) {
    const table = STRINGS[resolveLanguage(policyLanguage)];
    return (table && table[key]) || (STRINGS.en[key] ?? key);
  }

  globalThis.NeelimaExtI18n = { t, resolveLanguage, LANGUAGES: Object.keys(STRINGS), STRINGS };
})();
