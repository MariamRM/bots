# Amani Queen Protection Bot

1. Create a separate LINE Official Account named Amani Queen. Enable Messaging API under the existing Avi Bots provider so the same owner ID works.
2. Create a separate Deno Deploy app. If deploying from the bots repository, select the amani-queen directory. Use index.js and npm ci. Attach a new Deno KV database.
3. Set CHANNEL_SECRET and CHANNEL_ACCESS_TOKEN as Production secrets from the new channel only. Use SEEN_STORAGE=deno-kv. Any deployment missing credentials serves only a health page and rejects LINE requests with HTTP 503. If the production page says LINE is disabled, check the missing setting names in the runtime logs.
4. In LINE, verify the new app's HTTPS URL ending in /webhook. Enable webhooks and group chats. Disable automatic replies. Test /amani help and /amani claim in a group without another official account.
5. For the optional PC companion, copy .env.example to .env in this directory. Set BOT_BASIC_ID including @ and BOT_BASE_URL to the new HTTPS origin without a trailing slash. Fill in the new channel credentials privately. Run npm start --prefix experiments/reader from this folder. See [the companion guide](experiments/reader/README.md) for pairing and risks. Automatic removal starts disabled.

For group setup, bot-admin permissions, commands and LINE membership controls, read [GROUP_GUIDE.md](GROUP_GUIDE.md).

بوت LINE يرصد كثرة الرسائل والتكرار والكلمات والروابط المحددة في `index.js`، ويرسل تحذيرًا.

## التشغيل المحلي

```sh
npm ci
npm start
```

في أول إعداد فقط، انسخ `.env.example` إلى `.env` إذا لم يكن الملف موجودًا، ثم أدخل بيانات LINE الحقيقية. ملف `.env` مستبعد من Git. افتح `http://localhost:3001` للتحقق من التشغيل.

```sh
npm test
```

الاختبارات تستخدم بيانات وهمية وردود LINE محاكاة ولا ترسل رسائل حقيقية.

## النشر على Deno Deploy

1. ارفع المستودع إلى GitHub بعد التأكد أن `.env` و`node_modules` غير متتبّعين.
2. افتح https://console.deno.com/ وأنشئ تطبيقًا مرتبطًا بالمستودع وفرع `main`، واجعل مجلد التطبيق جذر المستودع.
3. يحدد `deno.json` تثبيت المكتبات بـ`npm ci` وتشغيل `index.js` كخادم ديناميكي. لا توجد خطوة بناء.
4. قبل النشر، أضف `CHANNEL_ACCESS_TOKEN` و`CHANNEL_SECRET` كـSecrets في Environment Variables لسياقي Production وPreview، لأن المعاينة تُشغَّل أثناء النشر. لا تضفهما لسياق Build.
5. انشر التطبيق وافتح رابط HTTPS الناتج، ثم استخدم الرابط مع `/webhook` في إعدادات LINE واضغط Verify وفعّل Use webhook.

إعدادات النشر: https://docs.deno.com/deploy/reference/builds/

إعدادات الأسرار: https://docs.deno.com/deploy/reference/env_vars_and_contexts/

## حدود النسخة الحالية

- الكلمات والنطاقات المحظورة في الكود أمثلة؛ عدّلها حسب احتياجك.
- التحذيرات ونقاط الخطورة وسجل الرسائل محفوظة في ذاكرة نسخة واحدة فقط. تضيع عند إعادة تشغيل التطبيق، ولا تتشارك بين النسخ؛ يلزم تخزين مشترك ودائم لضمان تتبع متسق على الاستضافة التي توسّع عدد النسخ تلقائيًا.
- تُسجّل أخطاء إرسال التحذيرات دون إعادة محاولة تلقائية. منع تكرار الأحداث مؤقت داخل نسخة الخادم نفسها فقط.
- تحقق من حدود الخطة المجانية الحالية على https://deno.com/deploy/pricing قبل النشر.
