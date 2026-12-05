import nodemailer from 'nodemailer';

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getMailConfig() {
  const user = (process.env.GMAIL_USER || '').trim();
  const pass = (process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  const to = (process.env.CLUB_NOTIFICATION_EMAIL || user).trim();

  if (!user || !pass || !to) {
    return null;
  }

  return { user, pass, to };
}

function buildRowsHtml(rows) {
  return rows
    .filter((row) => row && row.value !== undefined && row.value !== null && String(row.value).trim() !== '')
    .map(
      (row) => `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid #2b181f;color:#c9a9b3;font-size:13px;font-weight:600;width:36%;vertical-align:top;">
            ${escapeHtml(row.label)}
          </td>
          <td style="padding:10px 14px;border-bottom:1px solid #2b181f;color:#ffffff;font-size:14px;vertical-align:top;">
            ${escapeHtml(row.value)}
          </td>
        </tr>
      `
    )
    .join('');
}

function buildRowsText(rows) {
  return rows
    .filter((row) => row && row.value !== undefined && row.value !== null && String(row.value).trim() !== '')
    .map((row) => `${row.label}: ${row.value}`)
    .join('\n');
}

export async function sendClubNotificationEmail({ subject, badge, heading, summary, rows = [], adminUrl = 'https://admin.ytufok.com' }) {
  const config = getMailConfig();
  if (!config) {
    // Ortam değişkenleri henüz tanımlı değilse işlemi bozmadan sessizce geç
    return { sent: false, skipped: true };
  }

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: config.user,
        pass: config.pass
      },
      connectionTimeout: 6000,
      greetingTimeout: 6000,
      socketTimeout: 8000
    });

    const timestampTr = new Date().toLocaleString('tr-TR', {
      timeZone: 'Europe/Istanbul',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });

    const html = `
      <div style="margin:0;padding:24px;background-color:#12080b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#ffffff;">
        <div style="max-width:600px;margin:0 auto;background-color:#1b0c11;border:1px solid #3a1d27;border-radius:16px;overflow:hidden;">
          <div style="padding:22px 24px;background:linear-gradient(135deg,#4c0f22 0%,#260912 100%);border-bottom:1px solid #3a1d27;">
            <div style="display:inline-block;padding:4px 10px;border-radius:999px;background-color:rgba(255,255,255,0.12);color:#ffd6e2;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;">
              ${escapeHtml(badge || 'YTÜFOK BİLDİRİM')}
            </div>
            <h1 style="margin:12px 0 6px;font-size:20px;line-height:1.3;color:#ffffff;">
              ${escapeHtml(heading)}
            </h1>
            ${summary ? `<p style="margin:0;color:#e5c5cf;font-size:14px;line-height:1.5;">${escapeHtml(summary)}</p>` : ''}
          </div>

          <div style="padding:20px 24px;">
            <table style="width:100%;border-collapse:collapse;background-color:#14090d;border:1px solid #2b181f;border-radius:10px;overflow:hidden;">
              <tbody>
                ${buildRowsHtml(rows)}
                <tr>
                  <td style="padding:10px 14px;color:#c9a9b3;font-size:13px;font-weight:600;width:36%;">Talep Zamanı</td>
                  <td style="padding:10px 14px;color:#ffffff;font-size:14px;">${escapeHtml(timestampTr)}</td>
                </tr>
              </tbody>
            </table>

            <div style="margin-top:22px;text-align:center;">
              <a href="${escapeHtml(adminUrl)}" style="display:inline-block;padding:12px 24px;background-color:#ffffff;color:#260912;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px;">
                Yönetim Panelinde Görüntüle →
              </a>
            </div>
          </div>

          <div style="padding:14px 24px;border-top:1px solid #2b181f;color:#9f7f89;font-size:12px;text-align:center;">
            Bu e-posta YTÜFOK web sistemi (ytufok.com) tarafından otomatik gönderilmiştir.
          </div>
        </div>
      </div>
    `;

    const text = [
      `[${badge || 'YTÜFOK BİLDİRİM'}] ${heading}`,
      summary || '',
      '',
      buildRowsText(rows),
      `Talep Zamanı: ${timestampTr}`,
      '',
      `Yönetim Paneli: ${adminUrl}`
    ]
      .filter(Boolean)
      .join('\n');

    await transporter.sendMail({
      from: `"YTÜFOK Bildirim Sistemi" <${config.user}>`,
      to: config.to,
      subject,
      text,
      html
    });

    return { sent: true };
  } catch (error) {
    console.warn('Kulüp bildirim e-postası gönderilemedi:', error?.message || error);
    return { sent: false, error: error?.message || 'unknown_error' };
  }
}
