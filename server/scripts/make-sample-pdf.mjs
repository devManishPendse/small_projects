// Generates docs/sample.pdf - a fictional 6-page "Remote Work Policy" used by the "Try the sample PDF" button,
// the README walkthrough and the tests.   Run:  npm --prefix server run make-sample
import PDFDocument from 'pdfkit';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, '../../docs/sample.pdf');
fs.mkdirSync(path.dirname(out), { recursive: true });

const TOTAL = 6;
const doc = new PDFDocument({
  size: 'LETTER',
  margins: { top: 64, bottom: 64, left: 64, right: 64 },
  bufferPages: true,
  info: {
    Title: 'Northwind Labs - Remote Work Policy',
    Author: 'Northwind Labs People Team',
    Subject: 'Fictional sample document for DocTalk',
    CreationDate: new Date('2026-03-01T09:00:00Z'),
  },
});
doc.pipe(fs.createWriteStream(out));

const ROSE = '#be123c';
const h1 = (t) => doc.moveDown(0.8).font('Helvetica-Bold').fontSize(16).fillColor(ROSE).text(t).moveDown(0.4);
const p = (t) => doc.font('Helvetica').fontSize(11).fillColor('#1f2937').text(t, { lineGap: 3, align: 'left' }).moveDown(0.7);
const bullets = (items) => {
  for (const i of items) doc.font('Helvetica').fontSize(11).fillColor('#1f2937').text(`• ${i}`, { lineGap: 3, indent: 12 }).moveDown(0.3);
  doc.moveDown(0.4);
};

// ---- Page 1 ----
doc.font('Helvetica-Bold').fontSize(30).fillColor('#111827').text('Remote Work Policy');
doc.moveDown(0.2).font('Helvetica').fontSize(12).fillColor('#6b7280').text('Northwind Labs  |  Policy HR-014  |  Version 3.2  |  Effective 1 March 2026');
doc.moveDown(1.2);
h1('1. Purpose');
p('This policy explains how Northwind Labs employees may work away from a company office. We believe people do their best work when they have flexibility, clear expectations and the right tools, so this policy sets out who can work remotely, when we expect people to be available, what equipment the company provides and how we keep customer data safe.');
p('Northwind Labs is a software company of about 240 people in Dublin, Lisbon and Toronto. The policy applies in the same way in every location, except where local law requires something different. Where it does, the People Team will say so in writing.');
h1('2. Scope and eligibility');
p('The policy covers all permanent and fixed-term employees who have completed their 90-day probation period. During probation, new hires work from their home office location at least four days per week so that onboarding, mentoring and equipment setup go smoothly.');
p('Contractors and interns are not covered by this policy. Their working arrangements are set out in their individual agreements. Roles that need physical presence, such as the hardware lab technicians and the reception team, are eligible for remote work only for the parts of the role that can be done away from site.');
bullets([
  'Employees past probation may choose hybrid or fully remote arrangements, subject to manager approval.',
  'Employees on a performance improvement plan stay on the hybrid schedule until the plan closes.',
  'Eligibility is reviewed whenever an employee changes role, team or country of residence.',
]);

// ---- Page 2 ----
doc.addPage();
h1('3. Work arrangements');
p('There are three arrangements. Hybrid is the default for everyone past probation. Fully remote and office-based are available on request. Every employee records their arrangement in the HR system, and managers review it once a year during the January planning cycle.');
bullets([
  'Hybrid: employees work from an office on Tuesday, Wednesday and Thursday and from home on Monday and Friday. Teams may agree a different set of anchor days if all members consent.',
  'Fully remote: employees work from home every day and visit an office for quarterly planning weeks. Fully remote status needs approval from the employee\'s manager and the department head.',
  'Office-based: employees work from an office five days a week. This is available for anyone who finds it hard to work from home.',
]);
p('Requests to change arrangement are made in the HR system. Managers must answer within 10 working days. A request can be declined only for business reasons, which the manager must explain in writing, for example when a customer contract requires on-site staff.');
h1('4. Core hours and availability');
p('Remote employees are expected to be reachable between 10:00 and 15:00 in their own time zone. These are our core hours. Meetings that involve more than three people should be scheduled inside the core hours of all attendees whenever possible, and no meeting should be scheduled before 09:00 or after 17:30 local time without the explicit agreement of the attendees.');
p('Outside core hours, people may arrange their working day around personal commitments, as long as they deliver the agreed work and attend scheduled meetings. Employees must keep their calendar and chat status up to date so teammates know when they are away. Anyone who expects to be unavailable for more than two hours during core hours should tell their manager in advance.');
p('Employees in different time zones from the rest of their team agree a shared overlap of at least three hours with their manager. When the overlap is shorter, the team relies on written updates in the project channel so nobody is blocked waiting for a reply.');

// ---- Page 3 ----
doc.addPage();
h1('5. Equipment and stipends');
p('Northwind Labs provides every employee with a company laptop, a 27-inch monitor and a headset. Equipment stays the property of the company and must be returned within 14 days of the employee leaving. Laptops are replaced on a 36-month cycle, or sooner if they are no longer fit for the job.');
p('Employees who work remotely at least two days a week can claim the following home-office support. All amounts are in US dollars and are paid through the normal expenses process.');
bullets([
  'A one-time home-office stipend of $600 to buy a desk, chair or other furniture. It can be claimed once, within the first 12 months of remote work.',
  'A monthly internet and phone allowance of $45, paid with salary.',
  'A free ergonomic assessment by a qualified provider, offered every two years.',
  'Replacement of faulty company equipment within five working days.',
]);
p('Receipts are required for the home-office stipend and must be submitted within 60 days of purchase. Items bought with the stipend belong to the employee. The stipend is not available for entertainment equipment, household appliances or anything that is not used for work.');
p('Coworking memberships are not paid for by default. A manager may approve a coworking pass of up to $150 per month for employees whose home cannot be used for work, for example because of a shared living space. The employee should submit a request through the HR system with a short explanation.');

// ---- Page 4 ----
doc.addPage();
h1('6. Security and data protection');
p('Customer trust depends on how well we protect data wherever we work. Every employee must follow the rules below when working remotely. The Security team runs spot checks and may ask to inspect a device at any time.');
bullets([
  'Always connect to the company VPN before opening customer data, source code or internal tools.',
  'Multi-factor authentication is mandatory on every company account. Hardware security keys are issued to engineers and finance staff.',
  'Never work on customer data over public Wi-Fi unless the VPN is active. Do not use shared or borrowed computers for company work.',
  'Lock your screen whenever you step away. Devices lock automatically after five minutes of inactivity.',
  'Do not print documents that contain customer data. If printing is unavoidable, shred the pages after use.',
]);
p('If a company device is lost or stolen, or if you suspect that your account has been compromised, report it to the Security team within 2 hours through the #security-incident channel or by phone on +353 1 555 0142. Quick reporting lets us lock the device remotely and protects our customers. Nobody is penalised for reporting an honest mistake promptly.');
p('Personal devices may be used only to read email and chat through the approved mobile apps. Source code, customer exports and credentials must never be stored on personal devices or in personal cloud storage. Home routers should use WPA2 or WPA3 encryption and a password that is not the factory default.');

// ---- Page 5 ----
doc.addPage();
h1('7. Working from abroad');
p('Employees may work from another country for up to 20 working days per calendar year, for example to visit family or to travel while working. The request must be submitted at least 30 days in advance through the HR system, so that the People Team can check tax, immigration and data protection implications.');
p('Longer stays or permanent moves to another country are treated as relocations, not as remote work, and need separate approval. Northwind Labs cannot guarantee that a relocation is approved, because employing someone in a new country can create legal obligations for the company.');
bullets([
  'The destination must be in a country where Northwind Labs is able to employ people legally. The People Team keeps the list up to date.',
  'Employees must keep to core hours in the time zone of their team, unless the manager agrees otherwise.',
  'Work that involves restricted customer data cannot be done from countries on the Security team\'s restricted list.',
]);
h1('8. Expenses and travel');
p('Travel to a Northwind Labs office is not reimbursed when it is part of a normal hybrid schedule. Travel to quarterly planning weeks for fully remote employees is paid by the company: economy flights, up to three nights in a hotel at the company rate and a daily meal allowance of $60.');
p('Expense claims must be submitted within 60 days. Claims above $500 need approval from the department head before the money is spent. The Finance team pays approved claims in the next monthly payroll run.');

// ---- Page 6 ----
doc.addPage();
h1('9. Performance and wellbeing');
p('Remote work is judged by results, not by hours online. Managers set clear goals each quarter and hold a one-to-one check-in with every direct report at least once a week. Employees who work remotely are considered for promotion on exactly the same basis as office-based colleagues.');
p('We respect the right to disconnect. Employees are not expected to answer messages or email after 19:00 or on weekends and public holidays, unless they are on the published on-call rota. On-call engineers receive a stipend of $120 per week and one day of compensatory leave for every four on-call weeks served.');
bullets([
  'Take a proper lunch break away from the screen. Shared calendars should leave 12:00 to 13:00 free of meetings where possible.',
  'Use the free employee assistance programme for confidential counselling. The service is available 24 hours a day.',
  'Tell your manager if remote work is affecting your wellbeing. Together you can adjust the arrangement.',
]);
h1('10. Review and contacts');
p('The People Team reviews this policy once a year, in consultation with employee representatives, and publishes any changes at least 30 days before they take effect. The current version supersedes all previous remote work guidance, including Version 3.1 from September 2025.');
p('Questions about this policy should go to the People Team at people@northwindlabs.example or through the #ask-people channel. Security questions go to security@northwindlabs.example. Managers can find a decision guide and example conversations on the People Team intranet page.');

// ---- page numbers ----
const range = doc.bufferedPageRange();
for (let i = 0; i < range.count; i++) {
  doc.switchToPage(range.start + i);
  doc.page.margins.bottom = 0; // allow drawing in the bottom margin without creating a new page
  doc.font('Helvetica').fontSize(9).fillColor('#9ca3af').text(`Page ${i + 1} of ${TOTAL}`, 64, doc.page.height - 44, { align: 'right', width: doc.page.width - 128, lineBreak: false });
}
if (range.count !== TOTAL) console.warn(`Expected ${TOTAL} pages but generated ${range.count}`);
doc.end();
doc.on('end', () => console.log(`Wrote ${out}`));
