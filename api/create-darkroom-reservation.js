import { createClient } from '@supabase/supabase-js';
import { checkRateLimit, getClientIp, sanitizeString } from './_security.js';
import { sendClubNotificationEmail } from './_mailer.js';

const SUPABASE_URL = process.env.VITE_SUPABASE_URL || 'https://hqmwlrilmtblnsumwcmr.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ||
  process.env.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_FprSN-yF3DLUu8MRs-g7Yg_gSC9TQvj';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ success: false, message: 'Method not allowed' });
  }

  const clientIp = getClientIp(req);
  const rateCheck = checkRateLimit(clientIp, 'create_darkroom', 10, 10 * 60 * 1000);
  if (!rateCheck.allowed) {
    return res.status(429).json({
      success: false,
      message: `Çok fazla randevu talebinde bulundunuz. Lütfen ${rateCheck.retryAfterSeconds} saniye sonra tekrar deneyiniz.`
    });
  }

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const {
      slot_id,
      student_number,
      date,
      slot_time,
      session_type,
      process_type,
      film_count,
      film_format,
      film_type,
      scan_resolution,
      delivery_method,
      film_brands_and_asa,
      notes
    } = body;

    const cleanStudentNo = sanitizeString(student_number || '').replace(/\s+/g, '').trim();
    const cleanNotes = sanitizeString(notes || '').trim();
    const effectiveProcessType = process_type || session_type || 'bw_film';
    const isFilmScan = effectiveProcessType === 'film_scan';

    if (!slot_id || !cleanStudentNo || !date || !slot_time) {
      return res.status(400).json({
        success: false,
        message: 'Lütfen seans, öğrenci numarası ve tarih alanlarını eksiksiz doldurunuz.'
      });
    }

    // 1. Film Tarama Özel Kuralları Kontrolü (Epson V600 Photo)
    if (isFilmScan) {
      // Kural A: Yalnızca Çarşamba (3), Perşembe (4) ve Cuma (5) günleri rezervasyon alınabilir
      const [year, month, day] = date.split('-').map(Number);
      const dateObj = new Date(year, month - 1, day, 12, 0, 0);
      const dayOfWeek = dateObj.getDay(); // 0: Paz, 1: Pzt, 2: Sal, 3: Çar, 4: Per, 5: Cum, 6: Cmt

      if (dayOfWeek !== 3 && dayOfWeek !== 4 && dayOfWeek !== 5) {
        return res.status(400).json({
          success: false,
          message: 'Epson V600 ile film tarama rezervasyonları yalnızca Çarşamba, Perşembe ve Cuma günleri için kabul edilmektedir.'
        });
      }
    }

    const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

    // 2. Üye Kontrolü (Aktif & Normal Üyeler Dahil)
    let { data: member, error: memErr } = await supabase
      .from('members')
      .select('id, student_number, full_name, status, member_type')
      .eq('student_number', cleanStudentNo)
      .maybeSingle();

    if (memErr || !member) {
      // Eğer üye veritabanında henüz kayıtlı değilse, normal üye olarak otomatik tanımla
      try {
        const newMember = {
          student_number: cleanStudentNo,
          full_name: `Kulüp Üyesi (${cleanStudentNo})`,
          department: 'Yıldız Teknik Üniversitesi',
          status: 'active',
          member_type: 'normal',
          role: 'member'
        };
        const { data: created } = await supabase
          .from('members')
          .insert([newMember])
          .select()
          .maybeSingle();
        member = created || newMember;
      } catch (err) {
        console.warn('Darkroom member auto-creation fallback error:', err);
      }
    }

    if (!member) {
      return res.status(400).json({
        success: false,
        message: 'Girdiğiniz öğrenci numarası kulüp üye listesinde bulunamadı.'
      });
    }

    if (member.status === 'suspended') {
      return res.status(400).json({
        success: false,
        message: 'Kulüp üyeliğiniz askıya alınmıştır. Randevu oluşturamazsınız.'
      });
    }

    // 3. Film Tarama Günlük Kapasite Kontrolü (Günde max 1 film)
    if (isFilmScan) {
      const { data: existingDailyScans, error: scanErr } = await supabase
        .from('darkroom_reservations')
        .select('id')
        .eq('date', date)
        .or('process_type.eq.film_scan,session_type.eq.film_scan')
        .in('status', ['pending', 'approved', 'in_use', 'completed']);

      if (!scanErr && existingDailyScans && existingDailyScans.length >= 1) {
        return res.status(400).json({
          success: false,
          message: 'Bu tarihteki günlük film tarama kotası (günde maksimum 1 film) dolmuştur. Lütfen başka bir Çarşamba, Perşembe veya Cuma günü seçiniz.'
        });
      }
    }

    // 4. Seans Kontrolü (Sanal / dinamik tarama seansları hariç)
    const isVirtualSlot = String(slot_id).startsWith('scan-') || String(slot_id).startsWith('slot-scan-') || String(slot_id).startsWith('virtual-');
    if (!isVirtualSlot) {
      const { data: slot, error: slotErr } = await supabase
        .from('darkroom_slots')
        .select('id, is_active')
        .eq('id', slot_id)
        .maybeSingle();

      if (slotErr || !slot || slot.is_active === false) {
        return res.status(400).json({
          success: false,
          message: 'Seçilen seans artık müsait değildir.'
        });
      }
    }

    // 5. Mükerrer / Doluluk Kontrolü
    const { data: existingSlotBookings } = await supabase
      .from('darkroom_reservations')
      .select('id')
      .eq('slot_id', slot_id)
      .in('status', ['pending', 'approved', 'in_use']);

    if (existingSlotBookings && existingSlotBookings.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Bu randevu seansı için zaten aktif bir kayıt bulunmaktadır.'
      });
    }

    const randomSuffix = Math.random().toString(36).substring(2, 6).toUpperCase();
    const codePrefix = isFilmScan ? 'FT' : 'KO';
    const reservation_code = `${codePrefix}-${new Date().getFullYear()}-${randomSuffix}`;

    const newDarkroomRes = {
      id: crypto.randomUUID(),
      slot_id,
      member_id: member.id,
      student_number: cleanStudentNo,
      date,
      slot_time,
      process_type: effectiveProcessType,
      session_type: effectiveProcessType,
      film_count: isFilmScan ? 1 : (Number(film_count) || 1),
      status: 'pending',
      reservation_code,
      notes: cleanNotes,
      fee: isFilmScan ? 50 : 0,
      scanner_model: isFilmScan ? 'Epson Perfection V600 Photo' : null,
      film_format: film_format || null,
      film_type: film_type || null,
      scan_resolution: isFilmScan ? (scan_resolution || '3200 DPI (JPEG)') : null,
      delivery_method: isFilmScan ? (delivery_method || 'WeTransfer Bağlantısı') : null,
      film_brands_and_asa: film_brands_and_asa || null,
      created_at: new Date().toISOString()
    };

    const { data: inserted, error: insErr } = await supabase
      .from('darkroom_reservations')
      .insert([newDarkroomRes])
      .select()
      .single();

    if (insErr) throw insErr;

    const processLabels = {
      film_scan: 'Film Tarama (Epson Perfection V600)',
      bw_film: 'Siyah-Beyaz Film Banyosu',
      bw_print: 'Karanlık Oda Baskı',
      color_film: 'Renkli Film Banyosu'
    };
    const processLabel = processLabels[effectiveProcessType] || effectiveProcessType;

    // Kulüp mail adresine bildirim gönder
    await sendClubNotificationEmail({
      subject: `[YTÜFOK] Yeni ${isFilmScan ? 'Film Tarama' : 'Karanlık Oda'} Talebi (${reservation_code})`,
      badge: isFilmScan ? 'FİLM TARAMA TALEBİ' : 'KARANLIK ODA RANDEVUSU',
      heading: isFilmScan ? 'Yeni Film Tarama Talebi Geldi' : 'Yeni Karanlık Oda Randevusu Geldi',
      summary: `${member.full_name} (${cleanStudentNo}) tarafından ${date} tarihinde ${slot_time} seansı için yeni bir talep oluşturuldu.`,
      rows: [
        { label: 'Takip Kodu', value: reservation_code },
        { label: 'İşlem Türü', value: processLabel },
        { label: 'Üye Adı', value: member.full_name },
        { label: 'Öğrenci No', value: cleanStudentNo },
        { label: 'Tarih & Seans', value: `${date} • ${slot_time}` },
        { label: 'Film Sayısı', value: `${newDarkroomRes.film_count} rulo` },
        { label: 'Ücret', value: newDarkroomRes.fee > 0 ? `${newDarkroomRes.fee} ₺ (Teslimde Ödenir)` : 'Ücretsiz' },
        { label: 'Film Formatı / Türü', value: [film_format, film_type].filter(Boolean).join(' / ') },
        { label: 'Film Marka / ASA', value: film_brands_and_asa || '' },
        { label: 'Çözünürlük / Teslimat', value: isFilmScan ? `${newDarkroomRes.scan_resolution} • ${newDarkroomRes.delivery_method}` : '' },
        { label: 'Notlar', value: cleanNotes || '' }
      ]
    });

    const successMessage = isFilmScan
      ? `Film tarama randevunuz alındı! Takip Kodunuz: ${reservation_code}. Ücret: 50 ₺ (Kulüp odasında teslimde tahsil edilir).`
      : `Karanlık oda randevunuz oluşturuldu! Takip Kodunuz: ${reservation_code}.`;

    return res.status(200).json({
      success: true,
      data: inserted,
      reservation: inserted,
      reservation_code,
      message: successMessage
    });
  } catch (err) {
    return res.status(500).json({
      success: false,
      message: err?.message || 'Randevu oluşturulurken sunucu hatası oluştu.'
    });
  }
}
