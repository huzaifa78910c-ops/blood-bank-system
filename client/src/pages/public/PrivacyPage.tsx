/** Plain-language privacy notice for the data the system keeps. */
import { useSite } from '../../lib/site';
import { PageHero } from './PageHero';

export function PrivacyPage() {
  const site = useSite();
  const sections: [string, string][] = [
    ['What we keep', 'Your name, contact details and account type. For donors also date of birth, gender, weight, blood group, address and donation history. For requests the patient name, hospital, blood group, units and urgency.'],
    ['Why we keep it', 'To check whether donors can donate safely, to manage blood stock, to answer blood requests and to contact donors when their blood group is urgently needed.'],
    ['Who can see it', 'You can see your own records. Blood bank staff and administrators see donor and request records they need for their work. Hospital staff see only their own hospital’s requests. Nobody else.'],
    ['How we protect it', 'Passwords are stored encrypted (bcrypt). Sessions end after a period without activity, accounts lock after repeated wrong passwords, and every change to a record is written to an audit log. The database is backed up every day.'],
    ['Messages we send', 'Donors may receive email or SMS when their blood group is needed. You can accept or decline each request.'],
    ['Your choices', `You can update your details at any time after signing in. To close your account or ask about your data, contact ${site.orgName} at ${site.email}.`],
  ];
  return (
    <>
      <PageHero eyebrow="Privacy" title="How we look after your information">
        Medical information is personal. This is what we keep, why, and who can see it.
      </PageHero>
      <section className="mx-auto max-w-3xl space-y-8 px-4 py-14 sm:px-6">
        {sections.map(([h, t]) => (
          <div key={h}>
            <h2 className="font-[family-name:var(--font-serif)] text-2xl font-semibold">{h}</h2>
            <p className="mt-2 leading-relaxed text-slate-600">{t}</p>
          </div>
        ))}
      </section>
    </>
  );
}
