// Shade's "Guide to Completing HSP-Member Care Plan", read aloud one slide at a
// time. The narration is the guide's own text; the slide shows its main points.
//
// Each slide's audio is in public/training/hsp-guide/, made with
// scripts/training-audio/narrate.mjs from the narration below. Change the
// narration, then make the audio again: the server checks that each slide was
// open at least as long as its audio (`seconds`, in the seed).
import type { Slide } from './modules';

const audio = (n: number) => `/training/hsp-guide/slide-${String(n).padStart(2, '0')}.mp3`;

export const HSP_GUIDE_SLIDES: Omit<Slide, 'kind'>[] = [
  {
    title: 'Guide to Completing HSP-Member Care Plan',
    points: ['Gather the information you need', 'Write a complete, accurate and meaningful Care Plan', 'For every member receiving housing assistance'],
    narration:
      'Guide to Completing HSP-Member Care Plan. This guide is intended to help you gather the necessary information and develop a complete, accurate, and meaningful Care Plan for each member receiving housing assistance.',
  },
  {
    title: '1. Reason for requesting housing assistance',
    points: ['Why the member is requesting housing assistance', 'What led to their current housing situation', 'Homeless, in a shelter, staying with family or friends, at risk of eviction, or in unsafe or unstable housing'],
    narration:
      'Reason for Requesting Housing Assistance. Begin by documenting why the member is requesting housing assistance. Identify the circumstances that led to their current housing situation. Determine whether the member is homeless, living in a shelter, temporarily staying with family or friends, at risk of eviction, or living in unsafe or unstable housing.',
  },
  {
    title: '2. Current living situation and housing history',
    points: ['Where they are staying, for how long, and with whom', 'How they became homeless or experienced housing instability', 'Future housing goals: location, bedrooms and type of housing'],
    narration:
      "Current Living Situation and Housing History. Gather information about the member's current living arrangements, including where they are staying, how long they have been there, and who they are staying with. Document their past housing history, including how they became homeless or experienced housing instability. Also, identify their future housing goals, preferred location, bedroom needs, and type of housing they are seeking.",
  },
  {
    title: '3. Financial information: income and expenses',
    points: ['Every source of income, such as SSI, SSDI, Social Security, employment, TANF and SNAP', 'Monthly income, rental budget and ability to contribute toward rent', 'Expenses, debts, utilities and other financial challenges'],
    narration:
      "Financial Information: Income and Expenses. Document all sources of income, including SSI, SSDI, Social Security, employment, TANF, SNAP, and other benefits. Identify the member's monthly income, rental budget, and ability to contribute toward rent. Also, document household expenses, outstanding debts, utility responsibilities, and any financial challenges that may affect their ability to obtain or maintain housing.",
  },
  {
    title: '4. Medical and mental health needs',
    points: ['Medical conditions, mental health needs, mobility limitations and treatments', 'Primary care physician, appointments, medications and help accessing care', 'How these needs affect the housing search or keeping housing'],
    narration:
      "Medical and Mental Health Needs. Identify the member's reported medical conditions, mental health needs, mobility limitations, and ongoing treatments. Document whether the member has a primary care physician, attends scheduled appointments, takes prescribed medications, and requires assistance accessing healthcare services. Determine whether their medical needs affect their housing search or ability to maintain stable housing.",
  },
  {
    title: '5. Family and social support',
    points: ['Family, friends, caregivers and others who provide support', 'Children or other dependents, and transportation help', 'Gaps in support that may affect housing stability'],
    narration:
      'Family and Social Support. Identify family members, friends, caregivers, or other individuals who provide support. Document whether the member has children or other dependents, transportation assistance, or other social support systems. Identify any gaps in support that may affect their housing stability.',
  },
  {
    title: '6. Transportation and community resources',
    points: ['Reliable transportation to medical and housing appointments', 'Community resources, benefits and support services that can help'],
    narration:
      'Transportation and Community Resources. Determine whether the member has reliable transportation to attend medical appointments, housing appointments, and other essential activities. Identify available community resources, benefits, and support services that may help address their needs.',
  },
  {
    title: '7. Housing goals, stabilization and retention',
    points: ['Individualized goals based on the information collected', 'Immediate housing needs, housing search, finances, medical needs and keeping permanent housing', 'The actions the member will take and the help SCM will provide'],
    narration:
      "Housing Goals, Stabilization, and Retention. Develop individualized goals based on the information collected. Goals should address the member's immediate housing needs, housing search, financial stability, medical needs, and ability to maintain permanent housing. Document the specific actions the member will take and the assistance SCM will provide.",
  },
  {
    title: 'Use the Five W’s and How',
    points: ['Who is involved', 'What the challenges and needs are', 'When instability began and when follow-up happens', 'Where the member is staying and where they are seeking housing', 'Why the member needs assistance', 'How the member and SCM will reach the goals'],
    narration:
      "Important: Use the Five W's and How. Every Care Plan should provide enough detail to answer the following questions. Who: Who is involved in the member's housing and support needs? What: What are the member's current challenges and needs? When: When did the housing instability begin, and when will follow-up actions occur? Where: Where is the member currently staying, and where are they seeking housing? Why: Why does the member need housing assistance, and what circumstances contributed to their situation? How: How will the member work toward their goals, and how will SCM assist?",
  },
  {
    title: 'Staff expectations',
    points: ['A Care Plan tells the member’s story', 'The intake is used for every care plan goal', 'Accurate, detailed, individualized and supported by the member’s circumstances', 'Do not copy goals from one member’s plan to another'],
    narration:
      "Staff Expectations. Please remember that a Care Plan should tell the member's story, not simply list basic information or general goals. Every plan must clearly explain the member's circumstances, financial situation, health needs, barriers, and the steps necessary to achieve housing stability. The information gathered during the intake will be used to develop the member's Housing Search, Housing Stabilization, Housing Retention, Income and Expenses, and other applicable care plan goals. Please ensure that all information is accurate, detailed, individualized, and supported by the member's reported circumstances. Avoid copying the same general goals from one member's Care Plan to another. Each Care Plan should reflect the member's actual needs and the services required to help them achieve and maintain stable housing.",
  },
  {
    title: '8. Developing individualized goals and actions',
    points: ['Goals and actions come directly from the intake', 'Each goal addresses a specific need the member identified', 'Each action says what the member will do and how SCM will help'],
    narration:
      "Developing Individualized Goals and Actions. Once you have gathered all the necessary information about the member's housing situation, financial circumstances, medical needs, and personal barriers, you will use that information to develop the member's Goals and Actions. The Goals and Actions must directly reflect the information documented during the intake. Each goal should address a specific need or challenge identified by the member. The actions should explain what the member will do and how SCM will assist in helping the member achieve that goal. For example, if a member is homeless and temporarily staying with a friend, the housing goal should focus on identifying and securing permanent, affordable housing. If the member has difficulty managing monthly expenses, the goal should address budgeting, paying rent and utilities on time, and accessing financial resources. Remember: The intake information is the foundation of the entire Care Plan. You will use what you learn about the member to develop meaningful, individualized Goals and Actions. Do not create goals without first understanding the member's circumstances and needs. Every action must explain how the member and SCM will work together toward achieving the identified goal.",
  },
  {
    title: '9. Individualized goals and actions: no repetition',
    points: ['Each goal covers a different area of need', 'Never copy the same action under different goals', 'Housing Search, Housing Stabilization, Housing Retention, Income and Expenses, Medical Needs, Community Resources', 'Specific, measurable actions on every line'],
    narration:
      "Individualized Goals and Actions. No Repetition. Please make sure that you do not repeat the same Goals and Actions throughout a member's Care Plan. Each goal must address a different area of the member's needs, and each action must identify a specific step toward achieving that goal. Do not copy and paste the same actions under different goals. Every line must have its own meaningful and individualized action based on the member's circumstances. For example: Housing Search: Identify affordable housing, contact landlords, and complete rental applications. Housing Stabilization: Develop a monthly budget and establish a plan for managing household expenses. Housing Retention: Understand lease responsibilities, maintain communication with the landlord, and address housing concerns before they become serious. Income and Expenses: Maintain benefits, monitor monthly income, and plan for rent and utility payments. Medical Needs: Attend medical appointments and follow recommended treatment. Community Resources: Connect with local agencies and apply for available assistance programs. Each goal and action must serve a different purpose while working toward the member's overall housing stability. Staff are expected to write specific, and measurable actions for every line of the Care Plan. Repetitive or generic goals and actions will need to be revised.",
  },
].map((s, i) => ({ ...s, audio: audio(i + 1) }));
