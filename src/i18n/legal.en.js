// Textele legale în engleză (British English), aprobate de client: politica de confidențialitate și politica de
// cookies. Cuvânt cu cuvânt ca în documentul clientului; tests/legal-build.mjs le compară cu
// tests/fixtures/legal-en-approved.txt. NU se reformulează aici: o modificare de text o aprobă clientul.
//
// Marcaje în șiruri (parsate de src/lib/legal-text.js, randate fără `set:html`):
//   {FIRMA_DENUMIRE}        câmp din src/lib/firm.js (FIRMA_DENUMIRE, FIRMA_SEDIU, FIRMA_RC, FIRMA_CUI,
//                           FIRMA_CAPITAL, ZOHO_ENTITATE)
//   [text](https://…)       link extern (se deschide în tab nou); `mailto:` și `tel:` rămân în pagină
// Un bloc șir = paragraf; un bloc listă (array) = listă cu buline. Data „Last updated” vine din DATA_PUBLICARII_EN.

export const LEGAL_EN_UI = {
  eyebrow: 'LEGAL',
  updated: 'Last updated:',
  back: '← Back to AI17 HUB',
};

const MAIL = '[office@ai17hub.ro](mailto:office@ai17hub.ro)';
const TURNSTILE_ADDENDUM = '[Turnstile Privacy Addendum](https://www.cloudflare.com/turnstile-privacy-policy/)';

export const PRIVACY_EN = {
  title: 'Privacy policy · AI17 HUB',
  description: 'How we collect, store and use your personal data at AI17 HUB.',
  heading: 'Privacy policy',
  sections: [
    {
      heading: '1. Who we are',
      blocks: [
        'The controller of personal data for the services offered through the ai17hub.ro platform is {FIRMA_DENUMIRE} (“we”).',
        `{FIRMA_DENUMIRE} · Registered office: {FIRMA_SEDIU} · Trade Register no.: {FIRMA_RC} · Tax ID (CUI): {FIRMA_CUI} · Share capital: {FIRMA_CAPITAL} · ${MAIL} · [+40 746 123 553](tel:+40746123553)`,
      ],
    },
    {
      heading: '2. What data we collect',
      blocks: [
        'Through the contact form on the website we collect:',
        [
          'First name and surname',
          'Email address',
          'Phone number (optional) — so that we can contact you about your request',
          'Company / business name (optional)',
          'Selected area of interest',
          'The language you used to complete the form',
          'UTM parameters (traffic source) — collected automatically from the URL when the form is submitted, only if the page address contains them',
          'Your consent: the date and time of consent and the version of the policy in force at that moment (the website adds them to the email we receive, together with an internal request number)',
        ],
        'On every visit, Cloudflare, which hosts the website, processes your IP address and technical data about the request in order to deliver and protect the website. When you submit the form, your IP address is also sent to Cloudflare Turnstile. We do not store your IP address and we do not include it in emails.',
      ],
    },
    {
      heading: '3. Why we use this data',
      blocks: [
        'Your data is used for:',
        [
          'Contacting you with information about AI17 HUB incubation packages, partnerships, events or services, according to the interest you selected in the form',
          'Sending details about the selection calendar and guided visits',
          'Sending a single automatic email confirming that we received your message',
          'Keeping proof of your consent',
          'Understanding which channels work (UTM parameters)',
          'Delivering and securing the website and protecting the form against automated messages (spam)',
        ],
        'For contacting you, sending you details and the automatic confirmation email, the legal basis is the consent you give by ticking the box in the form (Art. 6(1)(a) GDPR). We keep proof of consent so that we can demonstrate it (Art. 7(1) GDPR). For the UTM parameters, the delivery and security of the website and spam protection, the legal basis is our legitimate interest (Art. 6(1)(f) GDPR): knowing which channels work, delivering the website and protecting it.',
      ],
    },
    {
      heading: '4. We do not sell or pass on your data',
      blocks: [
        'We do not sell, rent or pass on your personal data to third parties for commercial purposes. We do not use your data outside the purposes stated in this policy.',
        'Access to your data is limited to our team involved in the selection process and in communicating with potential members of the HUB, and to the providers in section 5, within the limits of the service they provide.',
      ],
    },
    {
      heading: '5. Service providers and transfers',
      blocks: [
        'We use the following service providers, which process data on our behalf, with appropriate security safeguards:',
        [
          'Cloudflare, Inc. — hosting and delivery of the website, including receiving the form (USA; EU-US Data Privacy Framework and, where it does not apply, standard contractual clauses)',
          `Cloudflare Turnstile (Cloudflare, Inc.) — spam check, necessary so that you can submit the form safely. The script loads and the check runs when you submit the form. It receives your IP address and technical signals from your browser, in order to tell a person from an automated program. Cloudflare also uses these signals as a separate controller, to improve its service (${TURNSTILE_ADDENDUM}).`,
          'Deep Logic SRL (Romania) — technical administration of the website and of the Resend account, as a processor',
          'Resend (Plus Five Five, Inc., USA) — sending the form emails, as a sub-processor',
          'Zoho ({ZOHO_ENTITATE}) — provider of the office@ai17hub.ro mailbox, with an account in the European region of the service (zoho.eu)',
        ],
        'When you submit the form, your data reaches office@ai17hub.ro by email (sent through Resend). After submitting, you see an on-screen message that we have received your data, and we automatically send you a single confirmation email at the address in the form, also through Resend. We do not use it for marketing, and we send at most one every 24 hours for the same address. To enforce this limit, Resend keeps a key derived from your address (a hash, not the address itself) for 24 hours. The website does not save the data in a database.',
        `Resend is based in the USA and stores the emails there, outside the European Economic Area. The transfer to Resend is based on the standard contractual clauses (Art. 46 GDPR) in the Resend agreement. Resend also participates in the EU-US Data Privacy Framework, recognized by an adequacy decision of the European Commission (Art. 45 GDPR). You can ask us for information about these safeguards, including a copy, at ${MAIL}.`,
      ],
    },
    {
      heading: '6. How long we keep the data',
      blocks: [
        'Messages sent through the form are kept for a maximum of 24 months from the date the form was completed, or until consent is withdrawn. Deletion from the office@ai17hub.ro mailbox is done manually, by a person on our team.',
        'If you withdraw your consent or ask us to delete your data, we delete the data from the mailbox within 30 days at most. The copy in Resend expires 30 days after sending, and the backups after a further 7 days, according to Resend’s documentation; earlier deletion is possible only through a request to Resend.',
      ],
    },
    {
      heading: '7. If you write to us directly or call us',
      blocks: [
        'If you contact us on WhatsApp, by email or by phone, we use the data you give us only to reply to you, on the basis of our legitimate interest in answering your message (Art. 6(1)(f) GDPR). We keep it for a maximum of 24 months. For WhatsApp, the [WhatsApp (Meta) privacy policy](https://www.whatsapp.com/legal/privacy-policy-eea) also applies.',
      ],
    },
    {
      heading: '8. Are you required to give us the data? Automated decisions',
      blocks: [
        'The data is not required by law or by contract. Without your name, email, interest and consent, the form cannot be submitted; the company name and phone number are optional.',
        `We do not make decisions based solely on automated processing that produce legal effects concerning you or similarly affect you (Art. 22 GDPR). Turnstile may automatically block a submission; in that case, you can write to us at ${MAIL}.`,
      ],
    },
    {
      heading: '9. Your rights',
      blocks: [
        'Under the GDPR, you have the right to:',
        [
          'Access the data we hold about you',
          'Correct inaccurate data',
          'Request the deletion of your data (the right to be forgotten)',
          'Request the restriction of processing',
          'Receive your data in a format that can be transferred (portability)',
          'Withdraw your consent at any time, without affecting the lawfulness of earlier processing',
          'Lodge a complaint with ANSPDCP, the Romanian data protection authority (Autoritatea Națională de Supraveghere a Prelucrării Datelor cu Caracter Personal, the National Supervisory Authority for Personal Data Processing): B-dul G-ral. Gheorghe Magheru 28-30, Sector 1, 010336 Bucharest, Romania, anspdcp@dataprotection.ro, +40 318 059 211, [www.dataprotection.ro](https://www.dataprotection.ro)',
        ],
        'Right to object: you may object at any time, on grounds relating to your particular situation, to processing based on our legitimate interest (Art. 21 GDPR).',
        `To exercise these rights, write to us at ${MAIL}. We reply within one month at most. This period may be extended by up to two months; in that case we let you know within the first month.`,
      ],
    },
    {
      heading: '10. Security',
      blocks: [
        'Your data is transmitted from the form over an encrypted HTTPS connection and reaches the office@ai17hub.ro mailbox. We do not store payment data.',
      ],
    },
    {
      heading: '11. Changes to this policy',
      blocks: [
        'Any change to this policy will be published on this page with a new update date. The version in force when the form is submitted is recorded in the email we receive.',
      ],
    },
  ],
};

export const COOKIES_EN = {
  title: 'Cookie policy · AI17 HUB',
  description: 'Information about the use of cookies on ai17hub.ro.',
  heading: 'Cookie policy',
  sections: [
    {
      heading: '1. What cookies are',
      blocks: [
        'Cookies are small text files stored in your browser when you visit a website. They allow the website to remember your preferences and to work correctly on later visits.',
      ],
    },
    {
      heading: '2. What we use',
      blocks: [
        'The website’s code does not set cookies and does not keep preferences in your browser. There is nothing for you to accept, which is why we do not show a cookie banner.',
        'Cloudflare, which hosts the website, and Cloudflare Turnstile may use technologies strictly necessary for security, described in the [Cloudflare cookie policy](https://www.cloudflare.com/cookie-policy/).',
      ],
    },
    {
      heading: '3. Spam check for the form (Cloudflare Turnstile)',
      blocks: [
        `The Cloudflare Turnstile script loads only when you submit the contact form and is necessary so that you can submit it safely. It tells a person from an automated program. It receives your IP address and technical signals from your browser. Cloudflare also uses them as a separate controller, to improve its service (${TURNSTILE_ADDENDUM}). We do not use it for advertising or statistics.`,
      ],
    },
    {
      heading: '4. UTM parameters',
      blocks: [
        'If the page address contains UTM parameters (the source of the link you followed), we read them only when you submit the contact form. We do not keep them in your browser.',
      ],
    },
    {
      heading: '5. What we do not use',
      blocks: [
        [
          'We do not use traffic analytics scripts on the website’s pages',
          'We do not use advertising or retargeting cookies',
          'We do not integrate Facebook Pixel, Google Ads or similar platforms',
          'We do not use social media cookies (like/share)',
        ],
      ],
    },
    {
      heading: '6. Data left in your browser',
      blocks: [
        'The previous version of the website kept your answer to the cookie banner in your browser. The website no longer uses it. You can delete it, like cookies, directly from your browser settings.',
      ],
    },
    {
      heading: '7. Contact',
      blocks: [`For questions about the use of cookies, you can contact us at ${MAIL}.`],
    },
  ],
};
