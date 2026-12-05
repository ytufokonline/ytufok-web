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
      department,
      date,
      slot_time,
      slot_label,
      session_type,
      process_type,
      film_count,
      film_format,
      film_type,
      scan_resolution,
      delivery_method,
      film_brands_and_asa,
      chemical_source,
      experience_level,
      paper_size,
      needs_assistance,
      notes
    } = body;

    const cleanStudentNo = sanitizeString(student_number || '').replace(/\s+/g, '').trim();
    const cleanNotes = sanitizeString(notes || '').trim();
    const effectiveSlotTime = sanitizeString(slot_time || slot_label || '').trim();
    const effectiveProcessType = process_type || session_type || 'bw_film';
    const isFilmScan = effectiveProcessType === 'film_scan';

    if (!slot_id || !cleanStudentNo || !date || !effectiveSlotTime) {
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
        .eq('process_type', 'film_scan')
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
    const effectiveFilmCount = isFilmScan ? 1 : (Number(film_count) || 1);
    const effectiveFee = isFilmScan ? 50 : 0;
    const effectiveScanRes = isFilmScan ? (scan_resolution || '3200 DPI (JPEG)') : null;
    const effectiveDelivery = isFilmScan ? (delivery_method || 'WeTransfer Bağlantısı') : null;
    const effectiveChemicalSource = isFilmScan ? 'personal' : (chemical_source || 'club');

    // Ek detayları standart 'notes' kolonunda okunabilir şekilde sakla
    const metaParts = [];
    if (isFilmScan) {
      metaParts.push('Film Tarama (Epson Perfection V600 Photo • 50 ₺)');
      if (film_format) metaParts.push(`Format: ${sanitizeString(film_format)}`);
      if (film_type) metaParts.push(`Film Türü: ${sanitizeString(film_type)}`);
      if (film_brands_and_asa) metaParts.push(`Marka/ASA: ${sanitizeString(film_brands_and_asa)}`);
      metaParts.push(`Çözünürlük: ${effectiveScanRes}`);
      metaParts.push(`Teslimat: ${effectiveDelivery}`);
    } else {
      metaParts.push(`Kimyasal: ${effectiveChemicalSource === 'club' ? 'Kulüp Kimyasalları' : 'Kendi Kimyası'}`);
      if (paper_size) metaParts.push(`Kağıt Boyutu: ${sanitizeString(paper_size)}`);
      if (film_brands_and_asa) metaParts.push(`Film/ASA: ${sanitizeString(film_brands_and_asa)}`);
      if (needs_assistance) metaParts.push('Yönetim Rehberliği İstendi');
    }
    if (department) metaParts.push(`Bölüm: ${sanitizeString(department)}`);
    const combinedNotes = [cleanNotes, metaParts.length > 0 ? `[${metaParts.join(' | ')}]` : ''].filter(Boolean).join('\n');

    // Supabase darkroom_reservations tablosunun gerçek şemasına birebir uyumlu kayıt
    const dbRecord = {
      id: crypto.randomUUID(),
      reservation_code,
      member_id: String(member.id || cleanStudentNo),
      student_number: cleanStudentNo,
      date,
      slot_id,
      slot_label: effectiveSlotTime,
      process_type: effectiveProcessType,
      film_type: isFilmScan
        ? [film_format, film_type, film_brands_and_asa].filter(Boolean).join(' • ') || null
        : (film_brands_and_asa || film_type || null),
      film_roll_count: effectiveFilmCount,
      paper_count: effectiveProcessType === 'photo_print' ? effectiveFilmCount : null,
      chemicals_needed: isFilmScan
        ? []
        : [effectiveChemicalSource === 'club' ? 'Kulüp Kimyasalları' : 'Kendi Kimyası'],
      enlarger_needed: effectiveProcessType === 'photo_print',
      experience_level: experience_level || null,
      notes: combinedNotes || null,
      status: 'pending',
      created_at: new Date().toISOString()
    };

    // Şema önbelleği kaynaklı eksik kolon hatalarına karşı güvenli insert döngüsü
    let payloadToInsert = { ...dbRecord };
    let inserted = null;
    let insErr = null;
    for (let attempt = 0; attempt < 5; attempt++) {
      const result = await supabase
        .from('darkroom_reservations')
        .insert([payloadToInsert])
        .select()
        .single();
      inserted = result.data;
      insErr = result.error;
      if (!insErr) break;

      const missingColMatch = String(insErr.message || '').match(/Could not find the '([^']+)' column/i);
      if (missingColMatch && missingColMatch[1] && Object.prototype.hasOwnProperty.call(payloadToInsert, missingColMatch[1])) {
        delete payloadToInsert[missingColMatch[1]];
        continue;
      }
      break;
    }

    if (insErr) throw insErr;

    const responseRecord = {
      ...(inserted || payloadToInsert),
      slot_time: effectiveSlotTime,
      session_type: effectiveProcessType,
      film_count: effectiveFilmCount,
      fee: effectiveFee,
      scanner_model: isFilmScan ? 'Epson Perfection V600 Photo' : null,
      film_format: film_format || null,
      film_type: film_type || null,
      scan_resolution: effectiveScanRes,
      delivery_method: effectiveDelivery,
      film_brands_and_asa: film_brands_and_asa || null,
      chemical_source: effectiveChemicalSource
    };

    const processLabels = {
      film_scan: 'Film Tarama (Epson Perfection V600)',
      bw_film: 'Siyah-Beyaz Film Banyosu',
      bw_print: 'Karanlık Oda Baskı',
      photo_print: 'Kağıda Fotoğraf Baskısı',
      color_film: 'Renkli Film Banyosu'
    };
    const processLabel = processLabels[effectiveProcessType] || effectiveProcessType;

    // Kulüp mail adresine bildirim gönder
    await sendClubNotificationEmail({
      subject: `[YTÜFOK] Yeni ${isFilmScan ? 'Film Tarama' : 'Karanlık Oda'} Talebi (${reservation_code})`,
      badge: isFilmScan ? 'FİLM TARAMA TALEBİ' : 'KARANLIK ODA RANDEVUSU',
      heading: isFilmScan ? 'Yeni Film Tarama Talebi Geldi' : 'Yeni Karanlık Oda Randevusu Geldi',
      summary: `${member.full_name} (${cleanStudentNo}) tarafından ${date} tarihinde ${effectiveSlotTime} seansı için yeni bir talep oluşturuldu.`,
      rows: [
        { label: 'Takip Kodu', value: reservation_code },
        { label: 'İşlem Türü', value: processLabel },
        { label: 'Üye Adı', value: member.full_name },
        { label: 'Öğrenci No', value: cleanStudentNo },
        { label: 'Bölüm', value: department || '' },
        { label: 'Tarih & Seans', value: `${date} • ${effectiveSlotTime}` },
        { label: isFilmScan ? 'Film Sayısı' : effectiveProcessType === 'photo_print' ? 'Baskı Adedi' : 'Film Sayısı', value: effectiveProcessType === 'photo_print' ? `${effectiveFilmCount} adet (${paper_size || 'Standart'})` : `${effectiveFilmCount} rulo` },
        { label: 'Ücret', value: effectiveFee > 0 ? `${effectiveFee} ₺ (Teslimde Ödenir)` : 'Ücretsiz' },
        { label: 'Kimyasal Kaynağı', value: isFilmScan ? '' : (effectiveChemicalSource === 'club' ? 'Kulüp Kimyasalları' : 'Kendi Kimyası') },
        { label: 'Rehberlik Talebi', value: !isFilmScan && needs_assistance ? 'Evet (Yönetim desteği istendi)' : '' },
        { label: 'Film Formatı / Türü', value: [film_format, film_type].filter(Boolean).join(' / ') },
        { label: 'Film Marka / ASA', value: film_brands_and_asa || '' },
        { label: 'Çözünürlük / Teslimat', value: isFilmScan ? `${effectiveScanRes} • ${effectiveDelivery}` : '' },
        { label: 'Notlar', value: cleanNotes || '' }
      ]
    });

    const successMessage = isFilmScan
      ? `Film tarama randevunuz alındı! Takip Kodunuz: ${reservation_code}. Ücret: 50 ₺ (Kulüp odasında teslimde tahsil edilir).`
      : `Karanlık oda randevunuz oluşturuldu! Takip Kodunuz: ${reservation_code}.`;

    return res.status(200).json({
      success: true,
      data: responseRecord,
      reservation: responseRecord,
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
