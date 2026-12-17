import nodemailer from "nodemailer";
import "../config/env.js";

const smtpPort = Number(process.env.SMTP_PORT || 587);
const smtpSecure = String(process.env.SMTP_SECURE || "").toLowerCase() === "true" || smtpPort === 465;
const smtpRequireTls = String(process.env.SMTP_REQUIRE_TLS || "").toLowerCase() === "true";
const mailFromAddress = process.env.SMTP_FROM || process.env.SMTP_USER;
const mailFromName = String(process.env.SMTP_FROM_NAME || "National Data Repository").replace(/["\r\n]/g, "");
const mailFrom = String(mailFromAddress || "").includes("<")
  ? mailFromAddress
  : `"${mailFromName}" <${mailFromAddress}>`;
const mailReplyTo = process.env.SMTP_REPLY_TO || mailFromAddress;

const transporter = nodemailer.createTransport({
  host: process.env.SMTP_HOST || "smtp.gmail.com",
  port: smtpPort,
  secure: smtpSecure,
  requireTLS: smtpRequireTls,
  auth: {
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASSWORD,
  },
});

const isSmtpConfigured = () => Boolean(process.env.SMTP_USER && process.env.SMTP_PASSWORD);

const sendMail = async (mailOptions, successMessage, errorMessage) => {
  if (!isSmtpConfigured()) {
    console.warn("SMTP email not sent: SMTP_USER and SMTP_PASSWORD are not configured.");
    return false;
  }

  try {
    await transporter.sendMail({ replyTo: mailReplyTo, ...mailOptions });
    console.log(successMessage);
    return true;
  } catch (error) {
    console.error(errorMessage, error);
    return false;
  }
};

const escapeHtml = (value) => String(value || "")
  .replaceAll("&", "&amp;")
  .replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;")
  .replaceAll('"', "&quot;")
  .replaceAll("'", "&#039;");

const plainName = (name) => String(name || "User").replace(/[\r\n]+/g, " ").trim() || "User";
const plainText = (value) => String(value ?? "").replace(/[\r\n]+/g, " ").trim();

/* ------------------------------------------------------------------ */
/* Shared layout                                                       */
/*                                                                     */
/* Table based with inline styles and bgcolor attributes so it renders */
/* the same in Outlook (Word engine), Gmail, Apple Mail and on mobile. */
/* ------------------------------------------------------------------ */

const BRAND = "#0f4c81";
const TEXT = "#1f2933";
const MUTED = "#5f6b7a";
const BORDER = "#dde3ea";
const FONT = "'Segoe UI', Arial, Helvetica, sans-serif";

const SIGN_OFF_TEXT = "Regards,\nNDR Support Team\nNational Data Repository\nDirectorate General of Hydrocarbons";
const FOOTER_TEXT = "This is an automated message from the National Data Repository. For assistance, reply to this email.";

const paragraph = (html) =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:15px;line-height:24px;color:${TEXT};">${html}</p>`;

const note = (html) =>
  `<p style="margin:0 0 16px;font-family:${FONT};font-size:13px;line-height:20px;color:${MUTED};">${html}</p>`;

// Outlook-safe button: the colour sits on the table cell, not only on the link.
const button = (label, href) => `
  <table role="presentation" border="0" cellpadding="0" cellspacing="0" style="margin:8px 0 24px;">
    <tr>
      <td align="center" bgcolor="${BRAND}" style="background-color:${BRAND};border-radius:4px;">
        <a href="${escapeHtml(href)}" target="_blank"
           style="display:inline-block;padding:12px 28px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:#ffffff;text-decoration:none;border:1px solid ${BRAND};border-radius:4px;">${escapeHtml(label)}</a>
      </td>
    </tr>
  </table>`;

const linkFallback = (href) =>
  note(`If the button does not work, copy this link into your browser:<br/><a href="${escapeHtml(href)}" style="color:${BRAND};word-break:break-all;">${escapeHtml(href)}</a>`);

// Two column label/value table for booking details.
const detailsTable = (rows) => {
  const body = rows
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== "")
    .map(([label, value], index, list) => {
      const border = index < list.length - 1 ? `border-bottom:1px solid ${BORDER};` : "";
      return `
      <tr>
        <td width="38%" valign="top" style="padding:10px 16px;${border}font-family:${FONT};font-size:14px;line-height:20px;color:${MUTED};">${escapeHtml(label)}</td>
        <td valign="top" style="padding:10px 16px;${border}font-family:${FONT};font-size:14px;line-height:20px;color:${TEXT};font-weight:600;">${escapeHtml(value)}</td>
      </tr>`;
    })
    .join("");
  return `
  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="#f7f9fb"
         style="margin:4px 0 24px;border:1px solid ${BORDER};border-radius:4px;background-color:#f7f9fb;">
    ${body}
  </table>`;
};

const detailsText = (rows) =>
  rows
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== "")
    .map(([label, value]) => `${label}: ${plainText(value)}`)
    .join("\n");

const callout = (html) => `
  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:4px 0 24px;">
    <tr>
      <td bgcolor="#f7f9fb" style="padding:14px 16px;border-left:4px solid ${BRAND};background-color:#f7f9fb;font-family:${FONT};font-size:14px;line-height:22px;color:${TEXT};">${html}</td>
    </tr>
  </table>`;

const codeBox = (code) => `
  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" style="margin:4px 0 24px;">
    <tr>
      <td align="center" bgcolor="#f7f9fb" style="padding:20px;border:1px solid ${BORDER};border-radius:4px;background-color:#f7f9fb;font-family:Consolas,'Courier New',monospace;font-size:30px;line-height:36px;font-weight:700;letter-spacing:8px;color:${TEXT};">${escapeHtml(code)}</td>
    </tr>
  </table>`;

const layout = ({ preheader, title, bodyHtml }) => `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="x-apple-disable-message-reformatting" />
<title>${escapeHtml(title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#f2f4f7;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#f2f4f7;">${escapeHtml(preheader || "")}</div>
  <table role="presentation" width="100%" border="0" cellpadding="0" cellspacing="0" bgcolor="#f2f4f7" style="background-color:#f2f4f7;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="600" border="0" cellpadding="0" cellspacing="0" style="width:100%;max-width:600px;">
          <tr>
            <td bgcolor="${BRAND}" style="height:4px;line-height:4px;font-size:0;background-color:${BRAND};">&nbsp;</td>
          </tr>
          <tr>
            <td bgcolor="#ffffff" style="padding:24px 32px 20px;background-color:#ffffff;border-left:1px solid ${BORDER};border-right:1px solid ${BORDER};border-bottom:1px solid ${BORDER};">
              <div style="font-family:${FONT};font-size:17px;line-height:22px;font-weight:700;color:${TEXT};">National Data Repository</div>
              <div style="font-family:${FONT};font-size:12px;line-height:18px;color:${MUTED};">Directorate General of Hydrocarbons, Government of India</div>
            </td>
          </tr>
          <tr>
            <td bgcolor="#ffffff" style="padding:32px 32px 8px;background-color:#ffffff;border-left:1px solid ${BORDER};border-right:1px solid ${BORDER};">
              <h1 style="margin:0 0 20px;font-family:${FONT};font-size:22px;line-height:30px;font-weight:600;color:${TEXT};">${escapeHtml(title)}</h1>
              ${bodyHtml}
              <p style="margin:8px 0 24px;font-family:${FONT};font-size:15px;line-height:24px;color:${TEXT};">Regards,<br/>NDR Support Team<br/><span style="color:${MUTED};font-size:13px;">National Data Repository, Directorate General of Hydrocarbons</span></p>
            </td>
          </tr>
          <tr>
            <td bgcolor="#ffffff" style="padding:16px 32px 24px;background-color:#ffffff;border:1px solid ${BORDER};border-top:1px solid ${BORDER};">
              <p style="margin:0;font-family:${FONT};font-size:12px;line-height:18px;color:${MUTED};">${escapeHtml(FOOTER_TEXT)}</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

const textEmail = (lines) => `${lines.filter((line) => line !== null && line !== undefined).join("\n\n")}\n\n${SIGN_OFF_TEXT}\n\n--\n${FOOTER_TEXT}\n`;

const appUrl = (path = "") => `${String(process.env.FRONTEND_URL || "").replace(/\/+$/, "")}${path}`;

const formatAmount = (value) =>
  `Rs. ${Number(value || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

/* ------------------------------------------------------------------ */
/* Account emails                                                      */
/* ------------------------------------------------------------------ */

const sendPasswordResetEmail = async ({ email, name, resetUrl, expiresMinutes }) => {
  const minutes = Number(expiresMinutes);
  return sendMail(
    {
      from: mailFrom,
      to: email,
      subject: "Reset your NDR account password",
      text: textEmail([
        `Dear ${plainName(name)},`,
        "We received a request to reset the password for your National Data Repository account.",
        `Reset your password: ${resetUrl}`,
        `This link expires in ${minutes} minutes and can be used only once. If you did not request a password reset, you can ignore this email; your current password will continue to work.`,
        "For your security, do not forward this email or share the link.",
      ]),
      html: layout({
        preheader: `Use this link within ${minutes} minutes to reset your password.`,
        title: "Reset your password",
        bodyHtml:
          paragraph(`Dear ${escapeHtml(plainName(name))},`) +
          paragraph("We received a request to reset the password for your National Data Repository account. Select the button below to choose a new password.") +
          button("Reset password", resetUrl) +
          paragraph(`This link expires in <strong>${minutes} minutes</strong> and can be used only once.`) +
          paragraph("If you did not request a password reset, you can ignore this email. Your current password will continue to work.") +
          linkFallback(resetUrl) +
          note("For your security, do not forward this email or share the link."),
      }),
    },
    `Password reset email sent to ${email}`,
    "Error sending password reset email:"
  );
};

const sendRegistrationOtpEmail = async ({ email, otp, expiresMinutes }) => {
  const minutes = Number(expiresMinutes);
  return sendMail(
    {
      from: mailFrom,
      to: email,
      subject: "Your NDR registration verification code",
      text: textEmail([
        "Dear Applicant,",
        "Use the following verification code to continue your National Data Repository registration:",
        String(otp),
        `This code expires in ${minutes} minutes and can be used only once. If you did not request this code, you can ignore this email.`,
        "Never share this code with anyone, including NDR staff.",
      ]),
      html: layout({
        preheader: `Your verification code is valid for ${minutes} minutes.`,
        title: "Verify your email address",
        bodyHtml:
          paragraph("Dear Applicant,") +
          paragraph("Use the following verification code to continue your National Data Repository registration.") +
          codeBox(otp) +
          paragraph(`This code expires in <strong>${minutes} minutes</strong> and can be used only once.`) +
          paragraph("If you did not request this code, you can ignore this email.") +
          note("Never share this code with anyone, including NDR staff."),
      }),
    },
    `Registration OTP email sent to ${email}`,
    "Error sending registration OTP email:"
  );
};

const sendRegistrationApprovedEmail = async ({ email, name, loginUrl }) => sendMail(
  {
    from: mailFrom,
    to: email,
    subject: "Your NDR account has been approved",
    text: textEmail([
      `Dear ${plainName(name)},`,
      "We are pleased to inform you that your registration with the National Data Repository has been approved. Your account is now active.",
      "You can sign in using your registered email address and password, and book Virtual Data Room sessions from your account.",
      `Sign in: ${loginUrl}`,
    ]),
    html: layout({
      preheader: "Your account is now active. You can sign in and book Virtual Data Room sessions.",
      title: "Your account has been approved",
      bodyHtml:
        paragraph(`Dear ${escapeHtml(plainName(name))},`) +
        paragraph("We are pleased to inform you that your registration with the National Data Repository has been approved. Your account is now active.") +
        paragraph("You can sign in using your registered email address and password, and book Virtual Data Room sessions from your account.") +
        button("Sign in to NDR", loginUrl) +
        linkFallback(loginUrl),
    }),
  },
  `Registration approval email sent to ${email}`,
  "Error sending registration approval email:"
);

const sendRegistrationRejectedEmail = async ({ email, name, reason, registerUrl }) => {
  const cleanReason = plainText(reason);
  return sendMail(
    {
      from: mailFrom,
      to: email,
      subject: "Update on your NDR registration request",
      text: textEmail([
        `Dear ${plainName(name)},`,
        "Thank you for your interest in the National Data Repository. After review, we are unable to approve your registration request at this time.",
        cleanReason ? `Reason: ${cleanReason}` : null,
        `You may submit a new registration with corrected details: ${registerUrl}`,
        "If you have any questions, reply to this email.",
      ]),
      html: layout({
        preheader: "Your registration request could not be approved. Details inside.",
        title: "Registration request not approved",
        bodyHtml:
          paragraph(`Dear ${escapeHtml(plainName(name))},`) +
          paragraph("Thank you for your interest in the National Data Repository. After review, we are unable to approve your registration request at this time.") +
          (cleanReason ? callout(`<strong>Reason:</strong> ${escapeHtml(cleanReason)}`) : "") +
          paragraph("You may submit a new registration with corrected details. If you have any questions, reply to this email.") +
          button("Register again", registerUrl) +
          linkFallback(registerUrl),
      }),
    },
    `Registration rejection email sent to ${email}`,
    "Error sending registration rejection email:"
  );
};

/* ------------------------------------------------------------------ */
/* Booking emails                                                      */
/* ------------------------------------------------------------------ */

/**
 * Booking created, payment pending.
 * @param {Object} data - { email, name, bookingId, room, startDate, endDate, durationLabel, totalPrice }
 */
const sendBookingConfirmation = async (data) => {
  const { email, name, bookingId, room, startDate, endDate, durationLabel, totalPrice } = data;
  const rows = [
    ["Booking ID", bookingId],
    ["Data room", room],
    ["Start", startDate],
    ["End", endDate],
    ["Duration", durationLabel || "As selected"],
    ["Amount payable", formatAmount(totalPrice)],
  ];
  const accountUrl = appUrl("/account");

  return sendMail(
    {
      from: mailFrom,
      to: email,
      subject: `Booking ${plainText(bookingId)} created: payment pending`,
      text: textEmail([
        `Dear ${plainName(name)},`,
        "Your Virtual Data Room booking has been created. Please complete the payment within 15 minutes to confirm it. Unpaid bookings are released automatically.",
        detailsText(rows),
        `View your bookings: ${accountUrl}`,
      ]),
      html: layout({
        preheader: `Complete payment within 15 minutes to confirm booking ${plainText(bookingId)}.`,
        title: "Booking created: payment pending",
        bodyHtml:
          paragraph(`Dear ${escapeHtml(plainName(name))},`) +
          paragraph("Your Virtual Data Room booking has been created. Please complete the payment within <strong>15 minutes</strong> to confirm it. Unpaid bookings are released automatically.") +
          detailsTable(rows) +
          button("View my bookings", accountUrl),
      }),
    },
    `Booking confirmation email sent to ${email}`,
    "Error sending booking confirmation email:"
  );
};

const sendBookingPaymentConfirmation = async (data) => {
  const { email, name, bookingId, room, startDate, endDate, durationLabel, totalPrice } = data;
  const rows = [
    ["Booking ID", bookingId],
    ["Data room", room],
    ["Start", startDate],
    ["End", endDate],
    ["Duration", durationLabel || "As selected"],
    ["Amount paid", formatAmount(totalPrice)],
  ];
  const accountUrl = appUrl("/account");

  return sendMail(
    {
      from: mailFrom,
      to: email,
      subject: `Booking ${plainText(bookingId)} confirmed: payment received`,
      text: textEmail([
        `Dear ${plainName(name)},`,
        "We have received your payment. Your Virtual Data Room booking is confirmed.",
        detailsText(rows),
        "Access closes automatically at the end time shown above.",
        `View your bookings: ${accountUrl}`,
      ]),
      html: layout({
        preheader: `Payment received. Booking ${plainText(bookingId)} is confirmed.`,
        title: "Booking confirmed",
        bodyHtml:
          paragraph(`Dear ${escapeHtml(plainName(name))},`) +
          paragraph("We have received your payment. Your Virtual Data Room booking is confirmed.") +
          detailsTable(rows) +
          paragraph("Access closes automatically at the end time shown above.") +
          button("View my bookings", accountUrl),
      }),
    },
    `Payment confirmation email sent to ${email}`,
    "Error sending payment confirmation email:"
  );
};

/**
 * A slot the user asked to be told about has become free.
 * @param {Object} data - { email, name, room, startDate, endDate }
 */
const sendSlotAvailableNotification = async (data) => {
  const { email, name, room, startDate, endDate } = data;
  const rows = [
    ["Data room", room],
    ["From", startDate],
    ["To", endDate],
  ];
  const bookUrl = appUrl("/book-vdr");

  return sendMail(
    {
      from: mailFrom,
      to: email,
      subject: `Slot now available: ${plainText(room)}`,
      text: textEmail([
        `Dear ${plainName(name)},`,
        "A Virtual Data Room slot you asked us to notify you about is now available.",
        detailsText(rows),
        "Slots are allocated on a first come, first served basis, so we recommend booking soon.",
        `Book now: ${bookUrl}`,
      ]),
      html: layout({
        preheader: `${plainText(room)} has become available for your requested dates.`,
        title: "A slot is now available",
        bodyHtml:
          paragraph(`Dear ${escapeHtml(plainName(name))},`) +
          paragraph("A Virtual Data Room slot you asked us to notify you about is now available.") +
          detailsTable(rows) +
          paragraph("Slots are allocated on a first come, first served basis, so we recommend booking soon.") +
          button("Book now", bookUrl),
      }),
    },
    `Slot available notification sent to ${email}`,
    "Error sending slot notification email:"
  );
};

/**
 * Booking cancelled (by the user or by an administrator).
 * @param {Object} data - { email, name, bookingId, room }
 */
const sendBookingCancellation = async (data) => {
  const { email, name, bookingId, room } = data;
  const rows = [
    ["Booking ID", bookingId],
    ["Data room", room],
  ];

  return sendMail(
    {
      from: mailFrom,
      to: email,
      subject: `Booking ${plainText(bookingId)} cancelled`,
      text: textEmail([
        `Dear ${plainName(name)},`,
        "Your Virtual Data Room booking has been cancelled.",
        detailsText(rows),
        "If you did not expect this or have any questions, reply to this email.",
      ]),
      html: layout({
        preheader: `Booking ${plainText(bookingId)} has been cancelled.`,
        title: "Booking cancelled",
        bodyHtml:
          paragraph(`Dear ${escapeHtml(plainName(name))},`) +
          paragraph("Your Virtual Data Room booking has been cancelled.") +
          detailsTable(rows) +
          paragraph("If you did not expect this or have any questions, reply to this email."),
      }),
    },
    `Cancellation email sent to ${email}`,
    "Error sending cancellation email:"
  );
};

export {
  sendRegistrationOtpEmail,
  sendRegistrationApprovedEmail,
  sendRegistrationRejectedEmail,
  sendPasswordResetEmail,
  sendBookingConfirmation,
  sendBookingPaymentConfirmation,
  sendSlotAvailableNotification,
  sendBookingCancellation,
};
