// SCEMS - University of Hail content: real halls, real recent events, and sample upcoming
// events across colleges, so the site shows what it would look like in use.
//
// Like seed-demo.js, a SEPARATE command from `db:seed` (reference data + first admin), and
// for demos only. Idempotent: halls are matched by name, hosts by email, events by title -
// running it again updates them, never duplicates them.
//
// Run with:  npm run db:seed:uoh     (loads .env from the repo root; run db:seed first)
//
// What is real and what is sample:
// - Halls given by the team: مركز الابتكار والريادة (150), مسرح كلية علوم وهندسة الحاسب (70),
//   فاب لاب (30), بهو كلية الهندسة (300). The medicine and education halls and their seats are
//   approximate, added so those colleges have a place.
// - Real events, from the university's own announcements: the Solutions Engineering workshop
//   (Sun 6 Dec 2026) and the AI Oasis meeting (Wed 2 Dec 2026), with their posters; the Huawei
//   Innovation Competition (its info session date here is a sample date).
// - Every other event is a sample in the university's style.
//
// Hosts are Organizer accounts named after the college, academy or centre. Their passwords are
// random and never shown: nobody signs in as them. An admin can set one from the dashboard
// (Users -> Edit -> New password) if a real person takes the account over.
//
// Posters are files in frontend/public/events, served by the site itself; SEED_IMAGE_BASE says
// where the site lives (default https://scems.site).
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const prisma = require('../src/lib/prisma');
const { bcryptRounds } = require('../src/config/env');

const IMAGE_BASE = (process.env.SEED_IMAGE_BASE || 'https://scems.site').replace(/\/+$/, '');
const poster = (file) => `${IMAGE_BASE}/events/${file}.jpg`;

/** A campus-time moment (UTC+3, no daylight saving) as a Date. */
const campus = (isoLocal) => new Date(`${isoLocal}:00+03:00`);

const COMPUTING = 'كلية علوم وهندسة الحاسب الآلي';

const VENUES = [
  { name: 'مركز الابتكار والريادة', building: 'المدينة الجامعية', location: null, capacity: 150 },
  { name: 'مسرح كلية علوم وهندسة الحاسب', building: COMPUTING, location: null, capacity: 70 },
  { name: 'فاب لاب', building: COMPUTING, location: 'معمل التصنيع الرقمي', capacity: 30 },
  { name: 'بهو كلية الهندسة', building: 'كلية الهندسة', location: null, capacity: 300 },
  // Approximate - for the medicine and education events.
  { name: 'المدرج الرئيسي - كلية الطب', building: 'كلية الطب', location: null, capacity: 200 },
  { name: 'مركز المهارات السريرية', building: 'كلية الطب', location: null, capacity: 40 },
  { name: 'مسرح كلية التربية', building: 'كلية التربية', location: null, capacity: 250 },
];

const HOSTS = {
  computing: { email: 'ccse@scems.site', fullName: COMPUTING },
  huawei: { email: 'huawei-ict-academy@scems.site', fullName: 'أكاديمية هواوي لتقنية المعلومات والاتصالات' },
  engineering: { email: 'engineering@scems.site', fullName: 'كلية الهندسة' },
  medicine: { email: 'medicine@scems.site', fullName: 'كلية الطب' },
  education: { email: 'education@scems.site', fullName: 'كلية التربية' },
  innovation: { email: 'innovation-center@scems.site', fullName: 'مركز الابتكار وريادة الأعمال' },
};

const EVENTS = [
  // ---------------------------------------------------------------- real (from announcements)
  {
    host: 'computing',
    title: 'ورشة هندسة الحلول والذكاء الرقمي',
    description:
      'Solutions Engineering & Digital Intelligence\n\n' +
      'نتعرّف كيف نحلّل المشكلة ونبني لها حلًّا متكاملًا، وكيف يدخل الذكاء الاصطناعي في تصميم الأنظمة وتطويرها.\n\n' +
      'يقدّمها: عبدالعزيز الضمادي ومعتز العنزي.',
    category: 'Workshop',
    venue: 'فاب لاب',
    capacity: 30,
    startsAt: campus('2026-12-06T12:00'),
    endsAt: campus('2026-12-06T14:00'),
    imageUrl: poster('solutions-engineering-workshop'),
  },
  {
    host: 'computing',
    title: 'اللقاء الأول مع ممثلي الجهات والقطاعات - واحة الذكاء الاصطناعي للمشاريع الناشئة',
    description:
      'اللقاء الأول مع ممثلي الجهات والقطاعات في برنامج «واحة الذكاء الاصطناعي للمشاريع الناشئة»، ضمن مبادرة «مسارات الذكاء».\n\n' +
      'الجهات المشاركة: وزارة البيئة والمياه والزراعة، هيئة التراث، هيئة تطوير منطقة حائل، تجمع حائل الصحي، ' +
      'وزارة النقل والخدمات اللوجستية، أمانة منطقة حائل، وجامعة حائل.',
    category: 'Seminar',
    venue: 'مسرح كلية علوم وهندسة الحاسب',
    capacity: 70,
    startsAt: campus('2026-12-02T10:00'),
    endsAt: campus('2026-12-02T12:00'),
    imageUrl: poster('ai-oasis-meeting'),
  },
  {
    host: 'huawei',
    title: 'مسابقة هواوي العالمية للابتكار 2026–2027 - لقاء تعريفي',
    description:
      'تدعو أكاديمية هواوي لتقنية المعلومات والاتصالات (Huawei ICT Academy) بجامعة حائل طلاب وطالبات كلية علوم وهندسة الحاسب ' +
      'للمشاركة في مسابقة هواوي العالمية للابتكار (Huawei Innovation Competition 2026–2027).\n\n' +
      'تُعد المسابقة فرصة مميزة لعرض مشاريعكم وأفكاركم الابتكارية على المستوى العالمي. ' +
      'في هذا اللقاء التعريفي: مسارات المسابقة، شروط المشاركة، وكيف تكوّن فريقك وتقدّم فكرتك.',
    category: 'Competition',
    venue: 'مركز الابتكار والريادة',
    capacity: 150,
    startsAt: campus('2026-12-16T11:00'),
    endsAt: campus('2026-12-16T12:30'),
    imageUrl: poster('huawei-innovation-competition'),
  },
  // ---------------------------------------------------------------- samples, in the same style
  {
    host: 'engineering',
    title: 'أساسيات الطباعة ثلاثية الأبعاد',
    description:
      'ورشة تطبيقية في فاب لاب: من تصميم القطعة على الحاسب إلى طباعتها.\n\n' +
      'نغطي أنواع الطابعات والخامات، وتجهيز الملف للطباعة، وأشهر الأخطاء وكيف تتجنبها. ' +
      'المقاعد محدودة، ويُفضّل إحضار حاسبك المحمول.',
    category: 'Workshop',
    venue: 'فاب لاب',
    capacity: 30,
    startsAt: campus('2026-12-14T13:00'),
    endsAt: campus('2026-12-14T15:00'),
    imageUrl: poster('3d-printing-workshop'),
  },
  {
    host: 'engineering',
    title: 'معرض مشاريع التخرج الهندسية',
    description:
      'يعرض طلاب كلية الهندسة مشاريع تخرجهم في الهندسة المدنية والكهربائية والميكانيكية والصناعية.\n\n' +
      'فرصة للتعرف على أفكار الطلاب، والتواصل معهم، والتصويت لأفضل مشروع. المعرض مفتوح لجميع منسوبي الجامعة وزوارها.',
    category: 'Other',
    customCategory: 'معرض',
    venue: 'بهو كلية الهندسة',
    capacity: 300,
    startsAt: campus('2026-12-15T09:00'),
    endsAt: campus('2026-12-15T13:00'),
    imageUrl: poster('engineering-projects-exhibition'),
  },
  {
    host: 'medicine',
    title: 'اليوم التوعوي للسكري',
    description:
      'يوم توعوي ينظمه طلاب كلية الطب: محاضرات قصيرة عن الوقاية والتعايش مع السكري، ' +
      'وفحص مجاني لمستوى السكر في الدم، وركن للتغذية الصحية.\n\nمفتوح للجميع.',
    category: 'Seminar',
    venue: 'المدرج الرئيسي - كلية الطب',
    capacity: 200,
    startsAt: campus('2026-12-17T10:00'),
    endsAt: campus('2026-12-17T13:00'),
    imageUrl: poster('diabetes-awareness-day'),
  },
  {
    host: 'medicine',
    title: 'دورة الإنعاش القلبي الرئوي الأساسي (BLS)',
    description:
      'تدريب عملي على الإنعاش القلبي الرئوي الأساسي واستخدام جهاز الصدمات الكهربائية الآلي (AED)، ' +
      'على مجسمات تدريبية وبإشراف مدربين معتمدين.\n\nتُمنح شهادة حضور لمن يُسجَّل حضوره.',
    category: 'Workshop',
    venue: 'مركز المهارات السريرية',
    capacity: 40,
    startsAt: campus('2026-12-20T09:00'),
    endsAt: campus('2026-12-20T14:00'),
    imageUrl: poster('bls-course'),
  },
  {
    host: 'education',
    title: 'ملتقى المعلم الرقمي',
    description:
      'ملتقى يجمع أعضاء هيئة التدريس وطلاب كلية التربية ومعلمين من الميدان، عن أدوات الذكاء الاصطناعي في التدريس والتقويم.\n\n' +
      'يتضمن عرضًا لتجارب عملية وجلسة نقاش مفتوحة.',
    category: 'Seminar',
    venue: 'مسرح كلية التربية',
    capacity: 250,
    startsAt: campus('2026-12-22T10:00'),
    endsAt: campus('2026-12-22T12:30'),
    imageUrl: poster('digital-teacher-forum'),
  },
  {
    host: 'innovation',
    title: 'هاكاثون حائل للحلول الذكية',
    description:
      'ثلاثة أيام لبناء حلول ذكية لتحديات حقيقية في منطقة حائل، بإرشاد مختصين من الجامعة والقطاعات.\n\n' +
      'الفرق من 3 إلى 5 أعضاء من أي تخصص، والتسجيل فردي ثم تُكوَّن الفرق في اليوم الأول. جوائز للمراكز الثلاثة الأولى.',
    category: 'Competition',
    venue: 'مركز الابتكار والريادة',
    capacity: 150,
    startsAt: campus('2027-01-07T09:00'),
    endsAt: campus('2027-01-09T17:00'),
    imageUrl: poster('hail-smart-solutions-hackathon'),
  },
];

async function seedVenues() {
  const ids = {};
  for (const v of VENUES) {
    const existing = await prisma.venue.findFirst({ where: { name: v.name }, select: { id: true } });
    const venue = existing
      ? await prisma.venue.update({ where: { id: existing.id }, data: v, select: { id: true } })
      : await prisma.venue.create({ data: v, select: { id: true } });
    ids[v.name] = venue.id;
  }
  return ids;
}

async function seedHosts() {
  const ids = {};
  for (const [key, h] of Object.entries(HOSTS)) {
    const existing = await prisma.user.findUnique({ where: { email: h.email }, select: { id: true } });
    const user =
      existing ??
      (await prisma.user.create({
        data: {
          email: h.email,
          fullName: h.fullName,
          organization: h.fullName,
          role: 'ORGANIZER',
          // Random and never shown: nobody signs in as a host until an admin sets a password.
          passwordHash: await bcrypt.hash(crypto.randomBytes(32).toString('base64url'), bcryptRounds),
        },
        select: { id: true },
      }));
    ids[key] = user.id;
  }
  return ids;
}

async function main() {
  const venueIds = await seedVenues();
  const hostIds = await seedHosts();
  const categories = await prisma.category.findMany({ select: { id: true, name: true } });
  const categoryId = (name) => {
    const c = categories.find((x) => x.name === name);
    if (!c) throw new Error(`Category "${name}" is missing - run npm run db:seed first`);
    return c.id;
  };

  let created = 0;
  let updated = 0;
  for (const e of EVENTS) {
    const data = {
      title: e.title,
      description: e.description,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      capacity: e.capacity,
      status: 'APPROVED',
      imageUrl: e.imageUrl,
      customCategory: e.customCategory ?? null,
      categoryId: categoryId(e.category),
      venueId: venueIds[e.venue],
      organizerId: hostIds[e.host],
    };
    const existing = await prisma.event.findFirst({ where: { title: e.title }, select: { id: true } });
    if (existing) {
      await prisma.event.update({ where: { id: existing.id }, data });
      updated += 1;
    } else {
      await prisma.event.create({ data });
      created += 1;
    }
  }
  console.log(`Halls: ${VENUES.length} · hosts: ${Object.keys(HOSTS).length} · events: ${created} new, ${updated} updated.`);
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
