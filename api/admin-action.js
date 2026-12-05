import { createClient } from '@supabase/supabase-js';
import { getAuthenticatedAdmin } from './_security.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://hqmwlrilmtblnsumwcmr.supabase.co';
// Öncelikli olarak service_role key kullanılır; tanımlı değilse anon key'e döner
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_FprSN-yF3DLUu8MRs-g7Yg_gSC9TQvj';

// Yönetim Kurulu (8 Üye) ve Denetim Kurulu (2 Üye) Öğrenci Numaraları
const BOARD_STUDENT_NUMBERS = new Set([
  '24084005', // Sıla Dönmez
  '21065054', // Yavuz Selim Bahadır
  '23084041', // Alara Tezelli
  '23084006', // Duru Anlar
  '24084023', // Yağmur Dursun
  '24084024', // Sümeyra Sever
  '24084602', // İlayda Sudem Güneş
  '24084025'  // Öykü Aydın
]);

const AUDIT_STUDENT_NUMBERS = new Set([
  '23023616', // Işıl Tınmaz
  '23084501'  // İlyas Güner
]);

async function normalizeAndRepairLeadershipMembers(supabase, membersList) {
  if (!Array.isArray(membersList) || membersList.length === 0) return [];
  const repairPromises = [];

  const normalized = membersList.map((m) => {
    if (!m) return m;
    const cleanNo = String(m.student_number || '').trim().toLowerCase().replace(/\s+/g, '');

    if (BOARD_STUDENT_NUMBERS.has(cleanNo)) {
      const targetRole = m.role === 'admin' ? 'admin' : 'board';
      const needsDbFix = m.member_type !== 'board' || (m.role !== 'board' && m.role !== 'admin') || m.status !== 'active';
      if (needsDbFix && m.id) {
        repairPromises.push(
          supabase
            .from('members')
            .update({ status: 'active', member_type: 'board', role: targetRole, updated_at: new Date().toISOString() })
            .eq('id', m.id)
            .then(() => {})
            .catch(() => {})
        );
      }
      return { ...m, status: 'active', member_type: 'board', role: targetRole };
    }

    if (AUDIT_STUDENT_NUMBERS.has(cleanNo)) {
      const needsDbFix = m.member_type !== 'audit' || m.status !== 'active';
      if (needsDbFix && m.id) {
        repairPromises.push(
          (async () => {
            try {
              const { error } = await supabase
                .from('members')
                .update({ status: 'active', member_type: 'audit', role: 'audit', updated_at: new Date().toISOString() })
                .eq('id', m.id);
              if (error) {
                await supabase
                  .from('members')
                  .update({ status: 'active', member_type: 'audit', updated_at: new Date().toISOString() })
                  .eq('id', m.id);
              }
            } catch {
              // ignore
            }
          })()
        );
      }
      return { ...m, status: 'active', member_type: 'audit', role: 'audit' };
    }

    return m;
  });

  if (repairPromises.length > 0) {
    await Promise.allSettled(repairPromises);
  }

  return normalized;
}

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
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-admin-token');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  // 1. ZORUNLU SUNUCU TARAFI OTURUM KONTROLÜ (BULGU-05 KORUMASI)
  const authenticatedAdmin = getAuthenticatedAdmin(req);
  if (!authenticatedAdmin) {
    return res.status(401).json({
      success: false,
      message: 'Yetkisiz işlem: Bu endpoint yalnızca geçerli bir yönetici oturum tokenı ile çağrılabilir.'
    });
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    const { action, payload } = body || {};

    if (!action) {
      return res.status(400).json({ success: false, message: 'Geçersiz istek: action parametresi gereklidir.' });
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

    // ==========================================
    // 0. ADMIN BUNDLE (YÖNETİCİ PANELİ TOPLU VERİ ÇEKİMİ)
    // ==========================================
    if (action === 'get_admin_bundle') {
      const [memRes, resRes, darkRes, sugRes, eventRes, evalRes] = await Promise.all([
        supabase.from('members').select('*').order('full_name', { ascending: true }),
        supabase.from('reservations').select('*').order('created_at', { ascending: false }),
        supabase.from('darkroom_reservations').select('*').order('created_at', { ascending: false }),
        supabase.from('event_suggestions').select('*').order('created_at', { ascending: false }),
        supabase.from('club_events').select('*').order('date', { ascending: false }),
        supabase.from('event_evaluations').select('*').order('created_at', { ascending: false })
      ]);

      const dbEvents = (eventRes.data || []).filter((e) => e && !MOCK_EVENT_IDS.has(e.id));
      const dbMap = new Map(dbEvents.map(e => [e.id, e]));
      const cleanEvents = DEFAULT_REAL_EVENTS.map(defaultEvent => {
        const dbEvent = dbMap.get(defaultEvent.id);
        if (dbEvent) {
          return { ...defaultEvent, ...dbEvent };
        }
        return defaultEvent;
      });
      dbEvents.forEach(dbEvent => {
        if (!cleanEvents.some(m => m.id === dbEvent.id)) {
          cleanEvents.unshift(dbEvent);
        }
      });

      const repairedMembers = await normalizeAndRepairLeadershipMembers(supabase, memRes.data || []);

      return res.status(200).json({
        success: true,
        data: {
          members: repairedMembers,
          reservations: resRes.data || [],
          darkroomReservations: darkRes.data || [],
          eventSuggestions: sugRes.data || [],
          events: cleanEvents,
          eventEvaluations: evalRes.data || []
        }
      });
    }

    // ==========================================
    // 1. ÜYE YÖNETİMİ (MEMBERS)
    // ==========================================
    if (action === 'get_members') {
      const { data, error } = await supabase
        .from('members')
        .select('*')
        .order('full_name', { ascending: true });

      if (error) throw error;
      const repairedMembers = await normalizeAndRepairLeadershipMembers(supabase, data || []);
      return res.status(200).json({ success: true, data: repairedMembers });
    }

    if (action === 'add_member') {
      const { data, error } = await supabase
        .from('members')
        .insert([payload])
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'update_member') {
      const { id, updates } = payload || {};
      if (!id || !updates) {
        return res.status(400).json({ success: false, message: 'id ve updates gereklidir.' });
      }

      const { data, error } = await supabase
        .from('members')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'delete_member') {
      const { id } = payload || {};
      if (!id) return res.status(400).json({ success: false, message: 'id gereklidir.' });

      const { error } = await supabase
        .from('members')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Üye silindi.' });
    }

    if (action === 'bulk_upsert_members') {
      const { studentNumbers, targetStatus = 'active', targetMemberType = 'active' } = payload || {};
      if (!Array.isArray(studentNumbers) || studentNumbers.length === 0) {
        return res.status(400).json({ success: false, message: 'Öğrenci numaraları listesi gereklidir.' });
      }

      let updatedCount = 0;
      let insertedCount = 0;

      for (const rawNum of studentNumbers) {
        const cleanNum = String(rawNum).trim();
        if (!cleanNum) continue;
        const normalizedNo = cleanNum.toLowerCase().replace(/\s+/g, '');

        // Yönetim ve Denetim Kurulu üyelerinin statüsü toplu güncelleme ile ezilmez
        if (BOARD_STUDENT_NUMBERS.has(normalizedNo) || AUDIT_STUDENT_NUMBERS.has(normalizedNo)) {
          continue;
        }

        const { data: existing } = await supabase
          .from('members')
          .select('id, student_number, full_name, role, member_type')
          .ilike('student_number', cleanNum)
          .maybeSingle();

        if (existing) {
          const isLeadership = existing.role === 'admin' || existing.role === 'board' || existing.role === 'audit' || existing.member_type === 'board' || existing.member_type === 'audit';
          if (isLeadership) {
            continue;
          }
          await supabase
            .from('members')
            .update({
              status: targetStatus,
              member_type: targetMemberType,
              updated_at: new Date().toISOString()
            })
            .eq('id', existing.id);
          updatedCount++;
        } else {
          await supabase
            .from('members')
            .insert([{
              student_number: cleanNum,
              full_name: `Kulüp Üyesi (${cleanNum})`,
              department: 'Yıldız Teknik Üniversitesi',
              status: targetStatus,
              member_type: targetMemberType,
              role: 'member'
            }]);
          insertedCount++;
        }
      }

      return res.status(200).json({
        success: true,
        message: `${updatedCount} üye güncellendi, ${insertedCount} yeni üye eklendi. Toplam ${updatedCount + insertedCount} üye aktif yapıldı.`,
        data: { updatedCount, insertedCount, total: updatedCount + insertedCount }
      });
    }

    // ==========================================
    // 2. REZERVASYON YÖNETİMİ (RESERVATIONS)
    // ==========================================
    if (action === 'get_reservations') {
      const { data, error } = await supabase
        .from('reservations')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      return res.status(200).json({ success: true, data: data || [] });
    }

    if (action === 'update_reservation') {
      const { id, updates } = payload || {};
      if (!id || !updates) {
        return res.status(400).json({ success: false, message: 'id ve updates gereklidir.' });
      }

      const { data, error } = await supabase
        .from('reservations')
        .update(updates)
        .eq('id', id)
        .select()
        .maybeSingle();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'delete_reservation') {
      const { id } = payload || {};
      if (!id) return res.status(400).json({ success: false, message: 'id gereklidir.' });

      const { error } = await supabase
        .from('reservations')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Rezervasyon silindi.' });
    }

    if (action === 'clear_all_reservations') {
      const { error } = await supabase
        .from('reservations')
        .delete()
        .neq('id', '00000000-0000-0000-0000-000000000000');

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Tüm rezervasyonlar temizlendi.' });
    }

    // ==========================================
    // 3. DUYURU YÖNETİMİ (ANNOUNCEMENTS)
    // ==========================================
    if (action === 'create_announcement') {
      const { data, error } = await supabase
        .from('announcements')
        .insert([payload])
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'update_announcement') {
      const { id, updates } = payload || {};
      const { data, error } = await supabase
        .from('announcements')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'delete_announcement') {
      const { id } = payload || {};
      const { error } = await supabase
        .from('announcements')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Duyuru silindi.' });
    }

    // ==========================================
    // 4. EKİPMAN YÖNETİMİ (EQUIPMENT)
    // ==========================================
    if (action === 'create_equipment') {
      const { data, error } = await supabase
        .from('equipment')
        .insert([payload])
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'update_equipment') {
      const { id, updates } = payload || {};
      const { data, error } = await supabase
        .from('equipment')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'delete_equipment') {
      const { id } = payload || {};
      const { error } = await supabase
        .from('equipment')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Ekipman silindi.' });
    }

    // ==========================================
    // 5. KARANLIK ODA YÖNETİMİ
    // ==========================================
    if (action === 'get_darkroom_reservations') {
      const { data, error } = await supabase
        .from('darkroom_reservations')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      return res.status(200).json({ success: true, data: data || [] });
    }

    if (action === 'update_darkroom_reservation') {
      const { id, updates } = payload || {};
      const { data, error } = await supabase
        .from('darkroom_reservations')
        .update(updates)
        .eq('id', id)
        .select()
        .maybeSingle();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'delete_darkroom_reservation') {
      const { id } = payload || {};
      const { error } = await supabase
        .from('darkroom_reservations')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Karanlık oda rezervasyonu silindi.' });
    }

    if (action === 'create_slot') {
      const { data, error } = await supabase
        .from('darkroom_slots')
        .insert([payload])
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'create_slots_batch') {
      const { data, error } = await supabase
        .from('darkroom_slots')
        .insert(payload)
        .select();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'update_slot') {
      const { id, updates } = payload || {};
      const { data, error } = await supabase
        .from('darkroom_slots')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'delete_slot') {
      const { id } = payload || {};
      const { error } = await supabase
        .from('darkroom_slots')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Seans silindi.' });
    }

    // ==========================================
    // 6. GEZİ YÖNETİMİ (TRIPS)
    // ==========================================
    if (action === 'create_trip') {
      const { data, error } = await supabase
        .from('trips')
        .insert([payload])
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'update_trip') {
      const { id, updates } = payload || {};
      const { data, error } = await supabase
        .from('trips')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'delete_trip') {
      const { id } = payload || {};
      const { error } = await supabase
        .from('trips')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Gezi silindi.' });
    }

    // ==========================================
    // 7. ETKİNLİK YÖNETİMİ (CLUB EVENTS)
    // ==========================================
    if (action === 'get_events') {
      try {
        const { data, error } = await supabase
          .from('club_events')
          .select('*')
          .order('date', { ascending: false });

        const dbEvents = (data || []).filter((e) => e && !MOCK_EVENT_IDS.has(e.id));
        const dbMap = new Map(dbEvents.map(e => [e.id, e]));
        const mergedEvents = DEFAULT_REAL_EVENTS.map(defaultEvent => {
          const dbEvent = dbMap.get(defaultEvent.id);
          if (dbEvent) {
            return { ...defaultEvent, ...dbEvent };
          }
          return defaultEvent;
        });
        dbEvents.forEach(dbEvent => {
          if (!mergedEvents.some(m => m.id === dbEvent.id)) {
            mergedEvents.unshift(dbEvent);
          }
        });

        return res.status(200).json({ success: true, data: mergedEvents });
      } catch (err) {
        return res.status(200).json({ success: true, data: DEFAULT_REAL_EVENTS });
      }
    }

    if (action === 'create_event') {
      try {
        const existingIdx = DEFAULT_REAL_EVENTS.findIndex(e => e.id === payload.id);
        if (existingIdx !== -1) {
          DEFAULT_REAL_EVENTS[existingIdx] = { ...DEFAULT_REAL_EVENTS[existingIdx], ...payload };
        } else {
          DEFAULT_REAL_EVENTS.unshift(payload);
        }

        const { data, error } = await supabase
          .from('club_events')
          .upsert([payload])
          .select()
          .single();

        if (error) {
          console.warn('Supabase create_event warning:', error?.message);
          return res.status(200).json({ success: true, data: payload });
        }
        return res.status(200).json({ success: true, data: data || payload });
      } catch (err) {
        return res.status(200).json({ success: true, data: payload });
      }
    }

    if (action === 'update_event') {
      try {
        const { id, updates } = payload || {};
        let baseRecord = {};
        const evIdx = DEFAULT_REAL_EVENTS.findIndex(e => e.id === id);
        if (evIdx !== -1) {
          DEFAULT_REAL_EVENTS[evIdx] = { ...DEFAULT_REAL_EVENTS[evIdx], ...updates };
          baseRecord = DEFAULT_REAL_EVENTS[evIdx];
        }

        const fullRecord = { ...baseRecord, id, ...updates };

        const { data, error } = await supabase
          .from('club_events')
          .upsert([fullRecord])
          .select()
          .single();

        if (error) {
          console.warn('Supabase update_event warning:', error?.message);
          return res.status(200).json({ success: true, data: fullRecord });
        }
        return res.status(200).json({ success: true, data: data || fullRecord });
      } catch (err) {
        return res.status(200).json({ success: true, data: payload });
      }
    }

    if (action === 'delete_event') {
      try {
        const { id } = payload || {};
        const delIdx = DEFAULT_REAL_EVENTS.findIndex(e => e.id === id);
        if (delIdx !== -1) {
          DEFAULT_REAL_EVENTS.splice(delIdx, 1);
        }

        const { error } = await supabase
          .from('club_events')
          .delete()
          .eq('id', id);

        if (error) {
          console.warn('Supabase delete_event warning:', error?.message);
        }
        return res.status(200).json({ success: true, message: 'Etkinlik silindi.' });
      } catch (err) {
        return res.status(200).json({ success: true, message: 'Etkinlik silindi.' });
      }
    }

    // ==========================================
    // 8. ETKİNLİK ÖNERİLERİ (EVENT SUGGESTIONS)
    // ==========================================
    if (action === 'get_suggestions') {
      const { data, error } = await supabase
        .from('event_suggestions')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      return res.status(200).json({ success: true, data: data || [] });
    }

    if (action === 'update_suggestion') {
      const { id, updates } = payload || {};
      const { data, error } = await supabase
        .from('event_suggestions')
        .update(updates)
        .eq('id', id)
        .select()
        .single();

      if (error) throw error;
      return res.status(200).json({ success: true, data });
    }

    if (action === 'delete_suggestion') {
      const { id } = payload || {};
      const { error } = await supabase
        .from('event_suggestions')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Öneri silindi.' });
    }

    // ==========================================
    // 9. ETKİNLİK DEĞERLENDİRMELERİ (EVALUATIONS)
    // ==========================================
    if (action === 'delete_evaluation') {
      const { id } = payload || {};
      const { error } = await supabase
        .from('event_evaluations')
        .delete()
        .eq('id', id);

      if (error) throw error;
      return res.status(200).json({ success: true, message: 'Değerlendirme silindi.' });
    }

    return res.status(400).json({ success: false, message: `Bilinmeyen aksiyon: ${action}` });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'İşlem yürütülürken sunucu hatası oluştu.'
    });
  }
}
