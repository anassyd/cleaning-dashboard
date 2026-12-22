# تقرير تجهيز بيئة العمل — Management System

> ⚠️ **وثيقة تاريخية — superseded by [`architecture/DECISIONS.md`](architecture/DECISIONS.md).** المعلومات عن NestJS وPrisma وتصميم `apps/` في هذه الوثيقة لم تعد تنطبق. المعتمد الآن: Fastify + Supabase (بدون ORM)، والمجلدات `mobile/` و`backend/` و`dashboard/` و`shared/`. هذه الوثيقة محفوظة كسجل ولا تُحدَّث.

**التاريخ:** 2026-12-20
**المرحلة:** تجهيز بيئة Claude Code بس. مفيش أي كود للتطبيق لسه.
**المشروع:** `d:\study\mobile`

---

## 1. الملخص

المشروع دلوقتي متجهّز كفريق هندسي جوه Claude Code:
- **ملف `CLAUDE.md`** بيحدد هدف المشروع والـ stack وقواعد الشغل، وبيتقري أول كل جلسة.
- **10 agents** متخصصين، كل واحد له دور وصلاحيات وحدود واضحة.
- **27 skill جديدة:** 17 knowledge skill، و10 workflow commands تتكتب كـ slash commands، و`security-audit` بتشتغل بالطريقتين.
- **15 ملف rules**، وقواعد الموبايل منفصلة عن قواعد الباك إند.
- **ملف `settings.json`** بيمنع الأوامر الخطيرة وبيحمي ملفات الـ secrets.

| البند | العدد | حجم المحتوى |
|---|---|---|
| CLAUDE.md + settings.json + .gitignore | 3 ملفات | 251 سطر |
| Agents | 10 | 448 سطر |
| Skills جديدة | 27 | 1,572 سطر |
| Rules | 15 | 426 سطر |
| **الإجمالي** | **55 ملف** | **≈ 2,700 سطر** |

### الحاجات اللي ماتعملتش (عن قصد)
- ماعملتش scaffold لأي تطبيق (Expo أو NestJS)، وماكتبتش كود.
- ماثبّتش أي dependencies.
- ماعملتش deploy، ولا git init، ولا push.
- ماألّفتش أي متطلبات بيزنس: لا أدوار ولا entities ولا صلاحيات.
- ماشلتش ولا عدّلت أي ملف كان موجود قبل كده.

---

## 2. فحص البيئة قبل أي تعديل

| العنصر | اللي اتلقى |
|---|---|
| المشروع | `.claude/skills/` فيه 20 skill جاهزة (Expo وEAS وVercel وUI)، وملف `skills-lock.json`. مفيش غيرهم |
| Git | المشروع مش git repository |
| CLAUDE.md / agents / rules / settings | مش موجودين |
| على مستوى الحساب | plugin `expo@claude-plugins-official` (نسخة 1.13.9)، وskill اسمها `find-skills` |
| الأدوات | Node v22.13.1، وnpm 11.1.0، وDocker 29.10.2، وgit 2.55 |

اتأكدت من شكل ملفات الـ skills والـ agents والـ rules من الـ docs الرسمية لـ Claude Code (code.claude.com/docs).

---

## 3. ملفات المشروع الأساسية

### `CLAUDE.md`
بيتقري أول كل جلسة، وفيه:
1. **هدف المشروع**، مع شرط إن مفيش متطلبات بيزنس تتعمل غير من PRD الـ user وافق عليه.
2. **الـ stack ثابت**، وأي تغيير فيه محتاج سبب تقني واضح وموافقتك.
3. **هيكل المشروع المقترح:** `apps/api` و`apps/mobile` و`docs/`، والـ system-architect يأكده في ADR-0001.
4. **معايير الـ architecture:** الـ contract الأول، والـ layers (Controller ← Service ← Prisma)، وفي الموبايل (Route ← Hook ← API client).
5. **Claude بيشتغل كـ Engineering Manager** بعشر خطوات، ومعاه جدول الـ agents ومسارات الشغل المعتادة.
6. **الـ skills والأوامر المتاحة.**
7. **ملخص قواعد الكود.**
8. **الـ quality gates:** جدول أوامر الفحص لكل تطبيق، وممنوع إن Claude يقول إن فحص نجح من غير ما يشغّله.
9. **متطلبات الأمان والتيستات والتوثيق.**
10. **حاجات لازم Claude يستأذن قبلها.**

### `.claude/settings.json`
| النوع | الأوامر |
|---|---|
| مسموح من غير ما يسأل | typecheck، وlint، وtest، وbuild، و`npm audit`، و`expo lint`، و`expo-doctor`، و`prisma validate/format/generate/migrate status`، و`docker compose config/ps/logs`، و`git status/diff/log` |
| بيسأل الأول | `git push`، و`prisma db push`، و`prisma migrate deploy`، و`docker compose down`، و`eas`، و`npm publish` |
| ممنوع | `prisma migrate reset`، و`git push --force`، و`git reset --hard`، و`rm -rf /`، وقراية ملفات `.env*` و`*.pem` و`*.p8` و`*.keystore` |

### `.gitignore`
بيستبعد `node_modules`، وملفات `.env` (ماعدا `.env.example`)، والمفاتيح، ومخرجات الـ build، وفولدرات `ios/` و`android/` اللي بتتولد تلقائي، و`settings.local.json`.

---

## 4. الـ Agents (`.claude/agents/`)

كل agent فيه: الدور، والصلاحيات، والمسؤوليات، والحدود، وطريقة الشغل، وشروط القبول، والفحوصات اللازمة.

| Agent | الدور | الأدوات | بيكتب في | الـ skills اللي بيحمّلها |
|---|---|---|---|---|
| system-architect | الـ architecture والـ ADRs والـ API contracts | Read, Grep, Glob, Write, Edit, WebFetch, WebSearch | `docs/` بس | system-architecture, api-contract-design, authentication-and-authorization |
| product-manager | PRD وuser stories وacceptance criteria والأولويات | Read, Grep, Glob, Write, Edit | `docs/prd/` | requirements-analysis, project-planning |
| ui-ux-designer | الـ flows والـ wireframes والـ tokens والـ accessibility | Read, Grep, Glob, Write, Edit | `docs/design/` و`src/theme/` | mobile-ui-design |
| mobile-developer | Expo وRouter وZustand وReact Query وSecureStore | + Bash | `apps/mobile/**` | mobile-development, mobile-ui-design, testing-and-quality |
| backend-developer | NestJS والـ auth والـ business logic والـ Swagger | + Bash | `apps/api/src/**` و`apps/api/test/**` | backend-development, nestjs-best-practices, authentication-and-authorization, testing-and-quality |
| database-engineer | Prisma والـ migrations والـ indexes والأداء | + Bash | `apps/api/prisma/**` | prisma-database-design, database-migrations, performance-optimization |
| qa-engineer | التيستات بكل أنواعها والتحقق من الـ bugs | + Bash | ملفات التيست بس | testing-and-quality |
| security-reviewer | مراجعة أمنية على OWASP وMASVS | Read, Grep, Glob, Bash | **بيقرا بس** | security-audit, authentication-and-authorization |
| devops-engineer | Docker وCI/CD والـ env والـ backups | + Bash | ملفات الـ infra | docker-and-deployment, release-management |
| code-reviewer | الجودة والالتزام بالـ architecture والأداء | Read, Grep, Glob, Bash | **بيقرا بس** | code-review-standards, performance-optimization |

**ضمانات مهمة:**
- مفيش اتنين agents بيكتبوا في نفس الملفات، عشان مايحصلش تعارض لو اشتغلوا في نفس الوقت.
- الـ schema ملك الـ database-engineer بس، والـ backend-developer لازم يطلب منه أي تعديل فيها.
- الـ qa-engineer ممنوع يعدّل الكود الأساسي، وممنوع يعمل skip لتيست.
- الـ reviewers مايقدروش يعدّلوا ملفات، بيطلعوا تقارير بس.

---

## 5. الـ Knowledge Skills (`.claude/skills/`) — 17

كل skill فيها: خطوات عملية، وchecklist، وأمثلة، وشروط قبول.

| Skill | فيها إيه |
|---|---|
| project-planning | تقسيم الشغل لمراحل ومهام، وتوزيع الملفات على الـ agents، وقالب للخطة |
| requirements-analysis | قالب PRD، وuser stories بمبادئ INVEST، وacceptance criteria بصيغة Given/When/Then، وMoSCoW/RICE |
| system-architecture | رسم الـ architecture المرجعي، وقالب ADR، وقايمة ADRs مقترحة |
| mobile-development | هيكل الفيتشر، وAPI client بيجدد الـ token مرة واحدة لو الطلبات اتزامنت، وqueries، وauth flow |
| mobile-ui-design | الـ flows والـ states والـ wireframes والـ tokens، وchecklist لـ WCAG 2.2 AA |
| backend-development | خطوات بناء endpoint، ومثال كامل لـ DTO وService وController |
| nestjs-best-practices | الـ lifecycle، والـ bootstrap، وAPP_GUARD/APP_FILTER، والـ config، وPrismaService، والـ Swagger plugin، والتيستات |
| prisma-database-design | قالب model، ودليل للقرارات (IDs وMoney وTime وdelete وtenancy)، وchecklist للـ indexes |
| api-contract-design | قالب contract، وإمتى التغيير يبقى breaking، ومقارنة الـ contract بالـ Swagger |
| authentication-and-authorization | JWT مع refresh tokens بتتغير كل مرة ومكشوف لو حد أعاد استخدامها، وguards، وفحص ملكية كل resource، وSecureStore |
| database-migrations | الأوامر وأمانها، ومراجعة الـ SQL، وطريقة expand/contract، والـ rollback |
| testing-and-quality | توزيع التيستات حسب المستوى، وe2e على Postgres حقيقي، وRNTL، وقالب لتقرير الـ gates |
| security-audit | checklist كامل على OWASP وAPI Top 10 وMASVS، وقالب للتقرير |
| performance-optimization | القياس قبل أي تعديل، وEXPLAIN، وN+1، والـ lists، والـ re-renders |
| code-review-standards | checklist للمراجعة، ومستويات الخطورة، وقالب للتقرير |
| docker-and-deployment | Dockerfile بأكتر من stage ومن غير root، وcompose فيه healthcheck، وCI، والـ backups |
| release-management | الـ versioning في الـ API والموبايل، وEAS، وchecklist للـ release، والـ rollback |

---

## 6. الـ Workflow Commands — 11

| الأمر | بيعمل إيه | مين بيشتغل |
|---|---|---|
| `/analyze-requirements <وصف>` | PRD مبدئي وأسئلة مفتوحة | product-manager |
| `/plan-project <مبادرة>` | خطة على مراحل بالمهام والملفات والفحوصات | Engineering Manager |
| `/design-architecture <PRD>` | contract وADRs وتصميم للداتا | system-architect (ومعاه database وui-ux لو محتاجين) |
| `/build-feature <PRD>` | تنفيذ كامل من الداتابيز للموبايل للتيستات للمراجعات | حسب الحاجة |
| `/build-api <contract>` | الـ endpoints بالتيستات | database-engineer ← backend-developer |
| `/build-mobile-screen <route>` | شاشة بكل حالاتها وتيستاتها | mobile-developer |
| `/review-database [scope]` | مراجعة الـ schema والـ migrations والـ queries | database-engineer (بيقرا بس) |
| `/test-all [api\|mobile]` | بيشغّل كل الـ quality gates ويعرض النتايج الحقيقية | Engineering Manager نفسه |
| `/security-audit [scope]` | تقرير أمني مرتّب حسب الخطورة | security-reviewer |
| `/review-code [base]` | تقرير مراجعة وحكم نهائي | code-reviewer |
| `/prepare-release <x.y.z>` | بيجهّز الـ release من غير ما ينفّذه | لازم تكتبه بنفسك |

---

## 7. الـ Engineering Rules (`.claude/rules/`) — 15

| الملف | إمتى بيتحمّل | فيه إيه |
|---|---|---|
| typescript.md | مع ملفات `**/*.{ts,tsx}` | strict mode، ومفيش `any` ولا `@ts-ignore`، وswitch بيغطي كل الحالات |
| naming-conventions.md | دايماً | جدول تسمية لكل حاجة: الملفات والـ DTOs والـ Prisma والـ REST والـ env والـ branches |
| folder-structure.md | دايماً | هيكل الباك إند والموبايل والـ docs، ومين يقدر يستورد من مين |
| error-handling.md | دايماً | exception filter واحد global، وتحويل أخطاء Prisma (P2002 ← 409، وP2025 ← 404)، وتعامل الموبايل مع الأخطاء |
| api-responses.md | الـ API والـ API client والـ docs | شكل الـ response (`{data, meta}` و`{error}`)، والـ status codes، والـ pagination |
| validation.md | دايماً | إعدادات ValidationPipe، والـ DTOs، والتحقق من الـ env |
| auth.md | دايماً | JWT والـ refresh tokens، وكل حاجة مقفولة إلا لو اتفتحت صراحة، وفحص الملكية (ضد IDOR)، وSecureStore |
| database.md | Prisma والـ services | قواعد الـ schema، والـ migrations، والـ queries، والـ **transactions** |
| logging.md | دايماً | logs متنظمة بـ requestId، والحاجات اللي ممنوع تتكتب في الـ logs |
| testing.md | ملفات التيست | توزيع التيستات، والتيستات اللازمة لكل endpoint، والـ coverage |
| security.md | دايماً | الـ secrets، وتأمين الباك إند، والموبايل، والـ dependencies، وDocker |
| documentation.md | دايماً | مين مسؤول عن كل doc، وقالب الـ ADR، وSwagger، وCHANGELOG |
| git-conventions.md | دايماً | Conventional Commits، وأسماء الـ branches، ومحتوى الـ PR |
| **mobile.md** | `apps/mobile/**` بس | Expo Router، والـ state، والـ UI، والـ networking، والـ gates |
| **backend.md** | `apps/api/**` بس | الـ bootstrap، والـ modules، والـ controllers والـ services، والحاجات المشتركة |

---

## 8. قرارات اتاخدت وأسبابها

| القرار | السبب |
|---|---|
| الـ skill اللي اتطلبت باسم `code-review` اتسمّت `code-review-standards` | الـ docs بتقول إن أي project skill بنفس اسم أمر جاهز بتحل محله، والاسم ده كان هيلغي الأمر الجاهز `/code-review` |
| عملت `security-audit` skill واحدة بدل اتنين | كانت مطلوبة مرتين (knowledge skill وslash command)، والاتنين بنفس الاسم |
| `/prepare-release` لازم تكتبه بنفسك | الـ release خطوة حساسة، فـ Claude مايشغّلهاش لوحده |
| npm workspaces كاقتراح مبدئي | npm متثبت أصلاً، فمش محتاجين نضيف أداة جديدة |
| مفيش CI workflow دلوقتي | مفيش تطبيقات لسه، فالـ pipeline كانت هتفشل. الـ template موجود في الـ skill |
| فولدر `docs/` فيه التقرير ده بس | الفولدرات الفرعية (`prd/` و`api/` و`adr/` وغيرها) هتتعمل لما نحتاجها |
| الـ skills بتقول "اتأكد من الـ version المتثبتة" | Prisma 7 وReanimated 4 وExpo SDK فيهم تغييرات بتكسر الكود القديم |

---

## 9. نتايج التحقق (اتشغلت فعلاً)

| الفحص | النتيجة |
|---|---|
| الـ frontmatter في الـ 10 agents: name وdescription، والاسم نفس اسم الملف | ✅ |
| الـ 23 skill اللي الـ agents بتحمّلها موجودة | ✅ 23 من 23 |
| الـ 27 skill الجديدة: كل واحدة فيها SKILL.md وdescription، والاسم نفس اسم الفولدر | ✅ |
| تكرار في الأسماء مع الـ skills الموجودة أو مع الـ plugin | ✅ مفيش |
| `settings.json` ملف JSON سليم | ✅ |
| الـ skills والـ agents الجديدة ظهرت فعلاً في Claude Code | ✅ |

**ملاحظة:** أول تشغيل للـ checker طلّع أخطاء، وطلع إن السبب bug في الـ checker نفسه: كان بيقسم الـ YAML lists عند كل شَرطة. صلّحته وأعدت الفحص، وطلع كله سليم. ونفس الـ checker ماعرفش يقرا description الـ skill الجاهزة `ui-ux-pro-max` بسبب طريقة تنسيقها، بس Claude Code بيحمّلها عادي.

---

## 10. ناقص ولسه محتاج قرار

| البند | الحالة | المطلوب |
|---|---|---|
| Git | مش متعمل له init | موافقتك على `git init` |
| الـ MCP server بتاع Expo | محتاج authorization | تعمله من `/mcp` في جلسة interactive |
| Maestro (E2E موبايل) | مش متثبت | لما نحتاجه، وبموافقتك |
| gitleaks (فحص الـ secrets) | مش متثبت | اختياري |
| EAS CLI | مش متثبت | لما نيجي نعمل builds |
| skills متكررة | الـ Expo skills موجودة في المشروع وفي الـ plugin الاتنين | ممكن تشيل نسخة منهم، دي حاجة اختيارية |
| ADRs مستنية قرار | multi-tenancy، وطريقة الـ IDs، وتشفير الباسوردات، وإزاي الموبايل ياخد الـ types من الـ API | تتحسم في `/design-architecture` |

---

## 11. الخطوة الجاية

1. توافق على `git init` (اختياري، بس مُستحسن).
2. `/analyze-requirements` ومعاها وصف النظام، وده بيطلع PRD وأسئلة.
3. تجاوب على الأسئلة وتوافق على الـ PRD.
4. `/design-architecture docs/prd/<feature>.md`.
5. `/plan-project`، وبعدها `/build-feature`.
