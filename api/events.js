import { createClient } from '@supabase/supabase-js';
import { getAuthenticatedAdmin } from './_security.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://hqmwlrilmtblnsumwcmr.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_FprSN-yF3DLUu8MRs-g7Yg_gSC9TQvj';

const MOCK_EVENT_IDS = new Set([
  'event-kapadokya-2026',
  'event-gece-atolyesi-2026',
  'event-studyo-portre-2026',
  'event-guz-sergisi-2026',
  'event-buyukada-2026',
  'event-eskisehir-2026',
  'event-darkroom-atolye-2026',
  'event-balat-photowalk-2026',
  'event-tanisma-egitim-2026'
]);

const DEFAULT_REAL_EVENTS = [
  {
    id: 'event-sony-video-2026',
    title: 'Sony Türkiye ile Temel Video Eğitimi',
    category: 'training',
    category_label: 'Eğitim',
    status: 'upcoming',
    date: '2026-11-26',
    end_date: '2026-11-26',
    time: '16:00 - 19:00',
    location: 'Sanat ve Tasarım Fakültesi',
    description: 'Sony Türkiye ekibiyle gerçekleştirdiğimiz temel fotoğraf eğitiminin ardından videonun temelinden başlayıp tüm detaylarını konuşacağız.',
    long_description: 'Detaylı program yakında paylaşılacaktır.',
    image_url: '/images/events/sony-video-egitimi.jpg',
    quota: 40,
    registered_count: 24,
    is_featured: true,
    organizer: 'YTÜFOK Yönetim Kurulu',
    created_at: '2026-11-10T12:00:00Z'
  },
  {
    id: 'event-ataturk-arboretumu-2026',
    title: 'Atatürk Arboretumu Gezisi',
    category: 'trip',
    category_label: 'Fotoğraf Gezisi',
    status: 'completed',
    date: '2026-10-31',
    end_date: '2026-10-31',
    time: '13:00 - 18:00',
    location: 'Atatürk Arboretumu',
    description: 'Dönemin ikinci gezisi sonbaharın renkleriyle görsel bir şölen oluşturan Atatürk Arboretumu oldu.',
    long_description: 'Birlikte Atatürk Arboretumuna gidip sonbaharın güzel renklerini fotoğrafladık.',
    image_url: '/images/events/ataturk-arboretumu.jpg',
    quota: 35,
    registered_count: 35,
    is_featured: false,
    trip_id: 'trip-1793030097689',
    organizer: 'Yavuz Selim Bahadır',
    created_at: '2026-10-26T15:54:57Z'
  },
  {
    id: 'event-buyukada-gezisi-2026',
    title: 'Büyükada Gezisi',
    category: 'trip',
    category_label: 'Fotoğraf Gezisi',
    status: 'completed',
    date: '2026-10-24',
    end_date: '2026-10-24',
    time: '10:00 - 18:00',
    location: 'Büyükada, İstanbul',
    description: 'Gezi kapsamında yeni üyelerimize Büyükada tanıtılacak ve fotoğraf yerleri gösterilecektir.',
    long_description: 'Dönemin ilk gezisi kapsamında yeni üyelerimizle Büyükada sokaklarında çekimler gerçekleştirdik.',
    image_url: '/images/events/buyukada-gezisi.jpg',
    quota: 30,
    registered_count: 30,
    is_featured: false,
    trip_id: 'trip-eskisehir-2026',
    organizer: 'Alara Tezelli',
    created_at: '2026-10-05T12:00:00Z'
  },
  {
    id: 'event-sony-fotograf-2026',
    title: 'Sony Türkiye ile Temel Fotoğrafçılık Eğitimi',
    category: 'training',
    category_label: 'Eğitim',
    status: 'completed',
    date: '2026-10-15',
    end_date: '2026-10-15',
    time: '17:00 - 20:00',
    location: 'Sanat ve Tasarım Fakültesi',
    description: 'Sony Türkiye ekibiyle gerçekleştirdiğimiz temel fotoğraf eğitiminde fotoğrafçılığın temellerini, diyafram, enstantane ve ISO ayarlarını konuştuk.',
    long_description: 'Kulübümüzün gövdeleri ve Sony ekipmanlarıyla temel atölye çalışması yapıldı.',
    image_url: '/images/events/sony-fotograf-egitimi.jpg',
    quota: 60,
    registered_count: 58,
    is_featured: false,
    organizer: 'YTÜFOK Yönetim Kurulu',
    created_at: '2026-10-01T10:00:00Z'
  }
];

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('CDN-Cache-Control', 'no-store');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-token');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

  // GET: Hem ziyaretçiler hem admin için en güncel etkinlik listesi
  if (req.method === 'GET') {
    try {
      const { data, error } = await supabase
        .from('club_events')
        .select('*')
        .order('date', { ascending: false });

      const dbEvents = (data || []).filter((e) => e && !MOCK_EVENT_IDS.has(e.id));
      const dbMap = new Map(dbEvents.map(e => [e.id, e]));

      // 1. Default etkinliklerin DB'deki en güncel hali (yeni görsel, başlık vs.) geçerlidir:
      const mergedEvents = DEFAULT_REAL_EVENTS.map(defaultEvent => {
        const dbEvent = dbMap.get(defaultEvent.id);
        if (dbEvent) {
          return { ...defaultEvent, ...dbEvent };
        }
        return defaultEvent;
      });

      // 2. Yöneticinin eklediği yeni etkinlikler varsa onları da ekle:
      dbEvents.forEach(dbEvent => {
        if (!mergedEvents.some(m => m.id === dbEvent.id)) {
          mergedEvents.unshift(dbEvent);
        }
      });

      return res.status(200).json({ success: true, data: mergedEvents });
    } catch {
      return res.status(200).json({ success: true, data: DEFAULT_REAL_EVENTS });
    }
  }

  // POST: Yetkili yönetici yeni veya güncellenen etkinlik kaydetme
  if (req.method === 'POST') {
    const admin = getAuthenticatedAdmin(req);
    if (!admin) {
      return res.status(401).json({ success: false, message: 'Yetkisiz erişim: Yönetici oturumu gereklidir.' });
    }

    try {
      const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
      const { id } = body || {};

      if (id) {
        const evIdx = DEFAULT_REAL_EVENTS.findIndex(e => e.id === id);
        if (evIdx !== -1) {
          DEFAULT_REAL_EVENTS[evIdx] = { ...DEFAULT_REAL_EVENTS[evIdx], ...body };
        } else {
          DEFAULT_REAL_EVENTS.unshift(body);
        }
      }

      const { data, error } = await supabase
        .from('club_events')
        .upsert([body])
        .select()
        .single();

      if (error) {
        console.warn('Supabase club_events upsert warning:', error?.message);
        return res.status(200).json({ success: true, data: body });
      }
      return res.status(200).json({ success: true, data: data || body });
    } catch (err) {
      return res.status(200).json({ success: true, data: body });
    }
  }

  return res.status(405).json({ success: false, message: 'Method not allowed' });
}
