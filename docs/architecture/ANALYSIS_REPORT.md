# تقرير مرحلة التحليل والتصميم — Cleaning Plan Manager

> ⚠️ **وثيقة تاريخية — superseded by [`DECISIONS.md`](DECISIONS.md).** المعلومات عن NestJS وPrisma وتصميم `apps/` في هذه الوثيقة لم تعد تنطبق. المعتمد الآن: Fastify + Supabase (بدون ORM)، والمجلدات `mobile/` و`backend/` و`dashboard/` و`shared/`. هذه الوثيقة محفوظة كسجل ولا تُحدَّث.

**التاريخ:** 2026-12-20
**المرحلة:** تحليل وتصميم بس، ولسه مفيش تنفيذ.
**المرجع:** `docs/Cleaning_Plan_Task.pdf`، وده الـ spec الرسمي من OrderKing Egypt.
**الحالة:** مستني قراراتك على الأسئلة في الجزء 6 من التقرير ده.

---

## 1. ملخص اللي اتعمل

- قريت الـ spec كله (5 صفحات)، وطلّعت منه كل المتطلبات ورقّمتها.
- كتبت **14 ملف تصميم** في `docs/architecture/`: الـ 13 اللي طلبتهم، وملف زيادة فيه رسم الـ architecture.
- لقيت **15 تناقض أو نقص** في الـ spec، وطلّعت **32 سؤال** محتاجين قرار منك.
- عملت فحص consistency بين الملفات، ولقى 4 أخطاء صلّحتهم، وكمان صلّحت bug في منطق تسجيل الـ scan.

### الحاجات اللي ماتعملتش (التزاماً بالتعليمات)
- ماكتبتش كود ولا شاشات ولا business logic.
- ماعملتش migrations ولا ثبّتت أي dependencies.
- ماعملتش deploy.
- ماعدّلتش أي ملف كان موجود. CLAUDE.md والـ agents والـ skills والـ rules زي ما هما.
- ماألّفتش متطلبات. أي حاجة مش في الـ spec متعلّم عليها **PROPOSED** ومربوطة بسؤال.

---

## 2. الملفات اللي اتعملت

| الملف | فيه إيه |
|---|---|
| `REQUIREMENTS.md` | كل متطلبات الـ spec مرقّمة ومعاها رقم الصفحة: 11 tech constraint، وحوالي 70 functional، و14 non-functional، و6 deliverables. ومعاهم قايمة بالحاجات اللي **مش** مطلوبة |
| `PRD.md` | 7 epics و17 user story، كل واحدة معاها acceptance criteria، وbusiness rules ليها مصدر، وافتراضات |
| `SYSTEM_ARCHITECTURE.md` | رسم Mermaid للنظام كله، و10 قرارات architecture بأسبابها، وsequence diagram للـ scan، وهيكل المشروع |
| `USER_ROLES_AND_PERMISSIONS.md` | الدورين (staff وadmin)، وصلاحيات كل endpoint، وصلاحيات الـ RLS لكل جدول |
| `MOBILE_APP_SPECIFICATION.md` | خريطة الـ Expo Router، و9 شاشات بكل حالاتها، وwireframe، والـ state، والـ design system، والـ accessibility |
| `DASHBOARD_SPECIFICATION.md` | 7 صفحات، والـ auth flow للـ admin، وتعريفات الـ KPIs، وطباعة الـ QR، والـ Proof Trail |
| `API_SPECIFICATION.md` | الـ 18 route اللي في الـ spec و7 مقترحة، بالـ request والـ response وكل الـ error codes |
| `DATABASE_DESIGN.md` | ER diagram، والجداول والـ constraints، و10 indexes، و14 function وtrigger، والـ RLS، والـ seed |
| `SECURITY_ARCHITECTURE.md` | Threat model (STRIDE)، والـ auth، والـ authorization على 5 طبقات، وأمان الـ QR والصور والـ secrets، وchecklist |
| `OFFLINE_SYNC_DESIGN.md` | 7 ضمانات، والـ queue على SQLite، والـ state machine، وخوارزمية الـ sync، وتصنيف الأخطاء، والوقت، والـ session |
| `AUDIT_LOG_DESIGN.md` | معادلة الـ hash، وtrigger آمن مع الطلبات المتزامنة، والحماية من الحذف والتعديل، والتحقق بـ 5 فحوصات، وحدوده |
| `TESTING_STRATEGY.md` | الأدوات، والـ quality gates، والحالات الحرجة للتيست، وchecklist للفيديو |
| `IMPLEMENTATION_ROADMAP.md` | 7 مراحل (P0–P6) بالتبعيات وشروط القبول والمخاطر والتقدير |
| `OPEN_QUESTIONS.md` | الـ 32 سؤال بالتفصيل (بالإنجليزي)، وجدول التناقضات |
| `ANALYSIS_REPORT.md` | التقرير ده |

---

## 3. ملخص التصميم

```
 الموبايل (Expo)          الداشبورد (React+Vite)
   │  JWT                     │  JWT        │ Supabase Auth + Realtime
   ▼                          ▼             ▼
 ┌──────────────── Fastify API ────────────────┐
 │ Zod · auth (JWKS + app_role) · rate-limit   │
 └──────────────┬──────────────────────────────┘
                │ supabase-js بالـ JWT بتاع المستخدم ← RLS
                ▼
 ┌──────────────── Supabase ───────────────────┐
 │ Postgres: جداول + RLS + RPC functions        │
 │ audit_log بـ hash chain · Storage خاص       │
 └─────────────────────────────────────────────┘
```

### أهم 10 قرارات
1. **الباك إند بيكلم Supabase بالـ JWT بتاع المستخدم نفسه**، فالـ RLS بتشتغل على كل query. لو فيه bug في الـ API، مستخدم مايقدرش يشوف داتا حد تاني. مفتاح الـ service-role للـ seed وعمليات الـ Auth admin بس.
2. **تسجيل الـ scan بيحصل جوه Postgres function واحدة** (`record_scan`)، والـ scan وسطر الـ audit بيتكتبوا مع بعض في نفس الـ transaction.
3. **`scan_id` اللي الموبايل بيولّده هو الـ primary key**، ومعاه `ON CONFLICT`. لو نفس الـ scan اتبعت تاني بيرجع الموجود بدل ما يتكرر.
4. **الدور بيتحط في الـ JWT كـ claim اسمه `app_role`** عن طريق Supabase Auth Hook. الـ claim اللي اسمه `role` محجوز لـ Supabase.
5. **الـ audit log بيتحمي بـ hash chain:** كل سطر فيه SHA-256 بيتحسب جوه Postgres تحت lock، ودي حاجة بتحمي الترتيب لو جم طلبات في نفس الوقت. محدش يقدر يعدّل أو يمسح سطر، حتى بمفتاح الـ service-role.
6. **الـ staff عمرهم ما ياخدوا الـ QR token.** بياخدوا بس الـ hash بتاعه، عشان التطبيق يعرف الأوضة وهو أوفلاين.
7. **الـ queue الأوفلاين في expo-sqlite، والتوكنز في SecureStore.** كل scan بيعدّي على الـ queue، أونلاين أو أوفلاين، فمفيش غير مسار كود واحد.
8. **الحالات (due/done/overdue/missed) بتتحسب ساعتها** بتوقيت القاهرة، ومش متخزنة. كده مفيش اعتماد على cron عشان النتايج تبقى صح.
9. **الصور بترفع على bucket خاص من خلال الباك إند**، وبيتعمل check على نوع الملف الحقيقي من أول bytes فيه. القراية بـ signed URLs بتنتهي بعد وقت قصير.
10. **الداشبورد بيعمل login بـ supabase-js** (عشان الـ Realtime)، وبياخد كل الداتا من الـ API.

---

## 4. التناقضات والنقص في الـ spec

| # | المشكلة | الحل المقترح |
|---|---|---|
| C-1 | "auto-logout on expiry" بيتعارض مع الشغل الأوفلاين ومع راحة المستخدم | Q-05 |
| C-2 | الـ spec عايز "JWT role claim"، بس الـ claim اللي اسمه `role` محجوز في Supabase | claim مخصوص اسمه `app_role` |
| C-3 | عمود `photo_url` بيتعارض مع الـ bucket الخاص | نخزّن الـ path، ونعمل signed URL وقت القراية |
| C-4 | فيه "deactivate schedule"، بس مفيش عمود `is_active` | نضيف العمود |
| C-5 | `frequency` مالهاش قيم محددة | Q-10 |
| C-6 | الداشبورد بيوزّع الـ staff، بس مفيش endpoint يرجّع قايمتهم | Q-08 |
| C-7 | الـ Proof Trail محتاج يعرض الـ audit log، بس مفيش endpoint لده | Q-08 |
| C-8 | "staff on duty" و"overdue/missed rooms" مش متعرّفين | Q-17، Q-16 |
| C-9 | الـ audit log بيشير بـ `scan_id` بس، فمش هيكشف لو حد عدّل الـ scan نفسه | Q-27b |
| C-10 | الداشبورد بيعمل login بـ Supabase مباشرةً، وفيه كمان `/auth/login` في الـ API | الاتنين صح: الداشبورد بـ supabase-js، والموبايل بالـ API |
| C-11 | "Forgot password" مالوش صفحة يكمّل عليها | Q-06 |
| C-12 | كلمة "missed" مش متعرّفة | Q-16d |
| C-13 | بيئة المشروع (NestJS/Prisma) عكس الـ spec (Fastify/Supabase) | Q-01 |
| C-14 | بنود الـ checklist مش محددة | Q-12 |
| C-15 | الـ scan اللي بيحصل بعد الـ window مش متغطّي | Q-16c |

---

## 5. الفحص اللي اتعمل

| الفحص | النتيجة |
|---|---|
| الـ 18 route اللي في الـ spec موجودة في الـ API spec | ✅ 18 من 18 |
| الـ 5 جداول اللي في الـ spec مستخدمة بنفس الأسماء في كل الملفات | ✅ |
| كل رقم سؤال متشار له في أي ملف له تعريف | ✅ بعد التصليح |
| مفيش فولدرات كود اتعملت (`mobile` و`backend` و`dashboard`) | ✅ |
| **أخطاء اتصلحت:** عدد الـ routes في الـ PRD كان مكتوب 22 والصح 18، و3 error codes ناقصة من الجدول، والـ checklist ماكانتش راجعة من `/rooms/my`، وأرقام أسئلة متشار لها من غير تعريف (Q-16a–d) | ✅ اتصلحوا |
| **bug اتصلح في منطق `record_scan`:** لو الـ QR بتاع الأوضة اتغيّر، والموبايل أعاد إرسال scan كان اتسجّل قبل كده، كان هيترفض. دلوقتي فحص التكرار بيحصل الأول، فبيرجع الـ scan الموجود | ✅ |

---

## 6. الأسئلة — محتاجة قرارك

**إزاي تجاوب:** لكل سؤال اقتراح جاهز. ممكن تكتب "موافق على الكل"، أو تكتب قرارك قدام أي سؤال في عمود **قرارك**.
🔴 = بيوقف بداية التنفيذ · 🟠 = لازم يتحسم قبل المرحلة بتاعته · 🟢 = ممكن يتأجل

### أ. البيئة والـ stack

| # | السؤال | الاقتراح | قرارك |
|---|---|---|---|
| Q-01 🔴 | البيئة (CLAUDE.md والـ rules والـ agents والـ skills) متجهزة لـ NestJS وPrisma وهيكل `apps/`، والـ spec عايز Fastify وSupabase وهيكل `/mobile /backend /dashboard`. أحدّثها؟ | أيوه: أحدّث CLAUDE.md، والـ rules (backend وdatabase وapi-responses وfolder-structure)، والـ agents (backend-developer وdatabase-engineer)، وأستبدل skills الـ NestJS وPrisma بنسخ لـ Fastify وSupabase | |
| Q-02 🔴 | الموافقة على مكتبات مش مذكورة في الـ spec. **موبايل:** React Query، Zustand، expo-sqlite، NetInfo، expo-crypto، expo-file-system، expo-image-manipulator، expo-haptics، Reanimated. **باك إند:** supabase-js، zod، fastify-type-provider-zod، @fastify/cors وhelmet وrate-limit وmultipart وswagger، jose، pdfkit. **داشبورد:** supabase-js، react-router، React Query، sonner، qrcode. **تيستات:** Vitest، jest-expo، Testing Library، Supabase CLI | توافق عليها كلها | |
| Q-03 🟠 | نعمل فولدر `shared/` فيه الـ Zod schemas والـ types المشتركة للتلات تطبيقات؟ | أيوه، بـ npm workspaces. كده يبقى فيه مكان واحد بس للـ contract | |
| Q-04 🔴 | Supabase local (CLI وDocker) ولا project على السيرفر؟ | local للتطوير والتيستات، وproject مجاني على السيرفر للتجربة على الموبايل بس لو احتجنا. فولدر `supabase/` جوه `backend/` | |

### ب. الـ Authentication

| # | السؤال | الاقتراح | قرارك |
|---|---|---|---|
| Q-05 🔴 | "auto-logout on expiry": لو اتنفذت حرفياً، الموظف هيتعمله logout كل ساعة | silent refresh، والـ logout يحصل بس لو التجديد فشل. الـ scans الأوفلاين مابتتمسحش أبداً مع الـ logout | |
| Q-06 🟠 | لينك الـ reset password يفتح فين؟ | صفحة `/reset-password` في الداشبورد، وتشتغل للـ staff كمان. البديل deep link في التطبيق | |
| Q-07 🟠 | الـ admins بيتعملوا إزاي؟ | من الـ seed أو SQL بس، والتسجيل من التطبيق دايماً بيعمل staff | |
| Q-07b 🟠 | نكتب بيانات الدخول التجريبية في الـ README؟ | أيوه (مطلوبة في الـ spec)، بإيميلات `@cleaningplan.test` | |
| Q-09 🟠 | شروط الباسورد، وتأكيد الإيميل | من 8 لـ 72 حرف، فيها حرف ورقم على الأقل. تأكيد الإيميل مقفول في نسخة التحدي | |

### ج. الـ API

| # | السؤال | الاقتراح | قرارك |
|---|---|---|---|
| Q-08 🟠 | نضيف endpoints مش في الـ spec بس الشاشات محتاجاها: `GET /staff`، و`GET /rooms/:id`، و`GET /audit`، و`GET /reports/summary`، و`POST /auth/refresh`، و`POST /auth/logout`، و`GET /health`؟ | أيوه كلها. من غير `/staff` و`/audit` مش هينفع نبني صفحات الداشبورد اللي في الـ spec | |
| Q-22 🟠 | نضيف `code` و`details` لشكل الخطأ `{statusCode, error, message}`؟ | أيوه، كحقول اختيارية. الـ sync الأوفلاين محتاج `code` عشان يفرّق بين الأخطاء اللي ينفع نعيد فيها والأخطاء النهائية | |
| Q-23 🟢 | نحط prefix أو versioning للـ routes (زي `/v1`)؟ | لأ، الـ routes زي ما هي في الـ spec بالظبط | |

### د. الداتا والجداول

| # | السؤال | الاقتراح | قرارك |
|---|---|---|---|
| Q-10 🔴 | معنى `frequency` | `daily` أو `weekly` مع أيام محددة. لو فيه أكتر من window في اليوم، يبقى أكتر من schedule | |
| Q-10b 🟠 | الدور رقم ولا نص؟ واسم الأوضة لازم يبقى unique؟ | الدور رقم. الاسم unique في نفس الدور | |
| Q-10c 🟠 | ينفع window تعدّي نص الليل (زي 22:00–02:00)؟ | لأ | |
| Q-10d 🔴 | الـ timezone | Africa/Cairo لمكان واحد، والتخزين بـ UTC | |
| Q-10e 🟠 | لو عدّلنا schedule، الحسابات القديمة بتتغير معاه | التعديل يقفل الـ schedule القديم ويعمل واحد جديد، فالتاريخ يفضل مظبوط | |
| Q-27b 🟠 | نضيف عمود `payload` للـ audit log، ونسجّل فيه عمليات الـ admin كمان؟ | أيوه للاتنين. ده بيخلي التلاعب في الـ scans يتكشف، وبيقوّي الـ Proof Trail | |
| Q-25 🟢 | ينفع نوقف حساب موظف؟ | مش في الـ scope. شيل الـ schedules بتاعته بيشيل أوضه | |

### هـ. قواعد الـ Scan

| # | السؤال | الاقتراح | قرارك |
|---|---|---|---|
| Q-11a 🔴 | لازم الموظف يكون متعيّن على الأوضة عشان يعمل لها scan؟ | أيوه، ولو مش متعيّن يترفض بـ 403 | |
| Q-11b 🔴 | scan أوفلاين بـ QR قديم، والـ admin غيّره قبل الـ sync | يترفض برسالة واضحة. البديل إننا نحتفظ بتاريخ التوكنز | |
| Q-11c 🟢 | حد ممكن يصوّر الـ QR ويعمل scan من بره الأوضة | نكتبها كقيود معروفة ومش هنعالجها (مش في الـ spec) | |
| Q-12 🟠 | بنود الـ checklist إيه؟ | قايمة ثابتة: "Floor mopped"، و"Bins emptied"، و"Surfaces wiped"، و"Supplies restocked". **محتاج البنود الحقيقية منك** | |
| Q-13 🟠 | حدود الصورة | صورة واحدة لكل scan، 5 MB كحد أقصى، والموبايل يضغطها لـ 1600px | |
| Q-13b 🟢 | السيرفر يمسح الـ EXIF من الصورة؟ | لأ، الضغط على الموبايل كفاية | |
| Q-14 🟠 | سياسة الصور والـ queue | الصورة ماتتغيرش بعد ما تترفع. الموظف يقدر يشيل الـ scans المرفوضة. الـ scans بتاعة حساب تاني تفضل مستنية صاحبها | |
| Q-15 🟠 | scan لنفس الأوضة مرتين ورا بعض | التطبيق يتجاهل نفس الـ QR لمدة 5 ثواني. السيرفر بيخزّن كل الـ scans، والإحصائيات بتعدّ الـ occurrence مرة واحدة | |
| Q-16a 🔴 | مين يقدر يخلّي الـ occurrence تبقى done؟ | أي موظف متعيّن على الأوضة | |
| Q-16b 🔴 | نثق في وقت الموبايل لما يكون أوفلاين؟ | أيوه، لحد 7 أيام قبل و5 دقايق بعد. الفرق الكبير يظهر كعلامة في الداشبورد | |
| Q-16c 🔴 | scan بعد نهاية الـ window | يفضل overdue أو missed، ويظهر كـ "late scan" | |
| Q-16d 🔴 | التعريفات: overdue = النهارده والـ window عدّت، missed = يوم فات | موافق | |
| Q-19 🟢 | قايمة الأوض تظهر وهو أوفلاين؟ | أيوه، بآخر نسخة اتحملت. ومفيش sync والتطبيق مقفول | |
| Q-20 🟢 | شكل محتوى الـ QR | `cpm:v1:<token>` | |

### و. الداشبورد والتقارير

| # | السؤال | الاقتراح | قرارك |
|---|---|---|---|
| Q-17 🟠 | تعريف الـ KPIs | **Cleanings today** = الـ occurrences اللي اتعملت النهارده. **Overdue** = الأوض المتأخرة النهارده. **Staff on duty** = الموظفين اللي عندهم شغل النهارده | |
| Q-18 🟢 | شكل طباعة الـ QR | طباعة أوضة واحدة، أو "طباعة الكل" بـ 4 في كل صفحة A4 | |
| Q-18b 🟢 | الصور تتحط جوه الـ PDF؟ | لأ، يتكتب "Photo: yes" ورقم الـ scan بس | |
| Q-26 🟢 | الـ admin يستخدم الموبايل؟ | لأ، الموبايل للـ staff بس | |
| Q-27 🟢 | محتوى تاب الـ Profile | الاسم، والإيميل، والدور، وحالة الـ sync، والثيم، والـ logout | |

### ز. الـ Bonus والجودة والشغل

| # | السؤال | الاقتراح | قرارك |
|---|---|---|---|
| Q-21 🟠 | أنهي bonus نعمله؟ | الثيم Dark/Light والـ Realtime feed. الـ push notifications لو فضل وقت، لأنها محتاجة dev build | |
| Q-24 🟠 | الهوية البصرية | ألوان navy وcoral زي الـ PDF، وخط النظام أو Inter. **إيه رأيك؟** | |
| Q-28 🟢 | اللغة | إنجليزي بس، ومن غير RTL | |
| Q-29 🟢 | أهداف الأداء | زي ما هي في TESTING §6 | |
| Q-30 🟠 | أدوات التيستات | Vitest للباك إند والداشبورد، وjest-expo للموبايل، وpgTAP للداتابيز | |
| Q-31 🟠 | Git | `git init` دلوقتي، وإنت تعمل الـ repo على GitHub. ومفيش deploy | |
| Q-32 🔴 | الـ spec متوقع 8–12 ساعة، والمطلوب production quality | الأساسي الأول، بعده التيستات، والـ bonus في الآخر | |

---

## 7. الخطوة الجاية

1. تجاوب على الأسئلة. الأسئلة الـ 🔴 على الأقل، أو تكتب "موافق على الكل".
2. أحدّث ملفات التصميم بقراراتك، وأقفل الـ API contract.
3. أحدّث البيئة (Q-01) بعد موافقتك.
4. نبدأ التنفيذ من المرحلة P1 حسب `IMPLEMENTATION_ROADMAP.md`. **مش هبدأ قبل موافقتك الصريحة.**
