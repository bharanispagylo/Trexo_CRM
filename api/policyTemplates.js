// Sample "Policies, Terms and Conditions", added once when the CRM is set up. After that it is an ordinary policy
// that Admins edit or delete. Words in [brackets] are shown in bold so they stand out as the parts to fill in.

const TERMS_POLICY_KEY = 'onboarding-terms';
const TERMS_POLICY_TITLE = 'Policies, Terms and Conditions';

const runs = (text) => text.split(/(\[[^\]]+\])/).filter(Boolean).map(part => (part.startsWith('[') ? { text: part, b: true } : { text: part }));
const h2 = (text) => ({ type: 'h2', runs: runs(text) });
const h3 = (text) => ({ type: 'h3', runs: runs(text) });
const p = (text) => ({ type: 'p', runs: runs(text) });
const ul = (...items) => ({ type: 'ul', items: items.map(runs) });

const TERMS_PLACEHOLDER = {
  blocks: [
    { type: 'p', runs: [{ text: 'Sample text: ', b: true }, { text: 'Admins, replace this with your own terms and the parts in [brackets] with your details, and delete this line.', i: true }] },
    { type: 'hr' },
    h2('1. About these terms'),
    p('These terms apply to everyone employed by [Company name] ("the Company"). They are part of your terms of employment, together with your offer letter and the policies on the Policies page of the CRM. If your offer letter says something different, your offer letter applies.'),
    h2('2. Your employment'),
    ul(
      'Probation: your first [6] months are a probation period. Either side may end the employment during probation with [15 days\'] notice.',
      'Notice period: after probation, the notice period is [60 days] on either side, or as stated in your offer letter.',
      'Working hours: [9:30 am to 6:30 pm], [Monday to Friday]. Your manager may agree other hours with you.',
      'Place of work: [office address], or remote where your manager agrees.'
    ),
    h2('3. Code of conduct'),
    p('We expect everyone to treat colleagues, clients and partners with respect. In particular:'),
    ul(
      'No harassment, bullying or discrimination of any kind.',
      'Be honest in your work, your timesheets and your expense claims.',
      'Tell your manager or [HR contact] about anything that worries you. You will not be treated badly for raising a concern in good faith.'
    ),
    h2('4. Confidentiality and intellectual property'),
    p('Keep the Company\'s and its clients\' information confidential, during your employment and after it ends. Work you create as part of your job belongs to the Company. Do not share client data, source code or business plans outside the Company without permission.'),
    h2('5. Company equipment and IT'),
    ul(
      'Look after the laptop and any other equipment you are given, and return it in good condition when you leave.',
      'Use only approved software, and keep your passwords to yourself.',
      'Report a lost or stolen device to [IT contact] straight away.'
    ),
    h2('6. Data protection and privacy'),
    p('The Company keeps your personal details to run your employment, payroll and benefits, as described in [the privacy notice]. Handle any personal data you see at work only as your job needs.'),
    h2('7. Leave and attendance'),
    p('Leave is earned and taken as set out in the Leave Policy on the Policies page. Apply for leave in the CRM, and tell your manager as early as you can if you are unwell.'),
    h2('8. Conflicts of interest'),
    p('Tell your manager about any other job, business or relationship that could conflict with your work for the Company, before you take it on.'),
    h2('9. Disciplinary action and ending employment'),
    p('Breaking these terms may lead to disciplinary action, up to ending your employment. Serious misconduct, such as fraud, theft or violence, may lead to dismissal without notice.'),
    h2('10. Changes to these terms'),
    p('The Company may update these terms. You will be told about changes, and the latest version is always on the Policies page.'),
    { type: 'hr' },
    h3('Acknowledgement'),
    p('By signing below, I confirm that I have read and understood these policies, terms and conditions and agree to follow them.')
  ]
};

module.exports = { TERMS_POLICY_KEY, TERMS_POLICY_TITLE, TERMS_PLACEHOLDER };
