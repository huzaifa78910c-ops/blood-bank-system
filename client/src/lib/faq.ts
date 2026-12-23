/**
 * Questions and answers shown on the FAQ page and the home page. Rules that
 * the System Administrator can change (ages, weight, interval) are filled in
 * from the live settings, so the answers are never out of date.
 */
import type { SiteInfo } from '@bbms/shared';

export interface FaqItem {
  q: string;
  a: string;
  topic: 'Donating' | 'Requesting blood' | 'Your account' | 'Safety and privacy';
}

export function faqItems(site: SiteInfo): FaqItem[] {
  const r = site.rules;
  return [
    {
      topic: 'Donating',
      q: 'Who can donate blood?',
      a: `Healthy people aged ${r.minAge} to ${r.maxAge} who weigh at least ${r.minWeightKg} kg and have not donated in the last ${r.intervalDays} days. Staff also check your health on the day before you donate.`,
    },
    {
      topic: 'Donating',
      q: 'How often can I donate?',
      a: `Whole blood can be donated once every ${r.intervalDays} days. Your donor profile shows the exact date you can give again.`,
    },
    {
      topic: 'Donating',
      q: 'How long does a donation take?',
      a: 'The donation itself takes about 10 minutes. With registration, a short health check and rest afterwards, plan for around 45 minutes.',
    },
    {
      topic: 'Donating',
      q: 'How should I prepare?',
      a: 'Sleep well, eat a normal meal and drink extra water before you come. Bring an ID card. Avoid heavy exercise for the rest of the day.',
    },
    {
      topic: 'Requesting blood',
      q: 'How do I request blood for a patient?',
      a: 'Create a Patient / Attendant account (or ask the hospital staff to do it), choose Request blood, and enter the patient, hospital, blood group, number of units and urgency. You can follow the status of the request online.',
    },
    {
      topic: 'Requesting blood',
      q: 'What happens if the blood group is out of stock?',
      a: 'The blood bank team can alert matching donors who are eligible right now by email and SMS. Donors accept or decline from the link, and staff see who is coming.',
    },
    {
      topic: 'Requesting blood',
      q: 'Which blood groups are compatible?',
      a: 'O- can give red cells to every group and AB+ can receive from every group. The full chart is on the home page under Blood compatibility.',
    },
    {
      topic: 'Your account',
      q: 'Do I need to confirm my email before signing in?',
      a: 'No. Your account is ready as soon as you register, and you are signed in straight away.',
    },
    {
      topic: 'Your account',
      q: 'I entered the wrong password several times. What now?',
      a: 'For your safety the account locks for 15 minutes after 5 wrong attempts. Wait and try again, or contact us to have it unlocked.',
    },
    {
      topic: 'Safety and privacy',
      q: 'Who can see my information?',
      a: 'Only you and authorised blood bank staff can see your personal and medical details. Every change to a record is written to an audit log.',
    },
    {
      topic: 'Safety and privacy',
      q: 'Is donated blood tested?',
      a: 'Yes. Every donation is screened before it enters stock. A unit that fails screening is never issued, and blood is used before its expiry date.',
    },
  ];
}
