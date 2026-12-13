// Standard job titles the user picks from when creating a job target. Each one
// carries the words job sites use for it (EN plus FR/IT/DE/ES), so a search for
// "Software engineer" also finds "Backend Developer" or "Sviluppatore software",
// and the category slugs of feeds that filter by category.

export type TitleFamily =
  | 'software'
  | 'data'
  | 'it'
  | 'support'
  | 'design'
  | 'product'
  | 'marketing'
  | 'sales'
  | 'admin'
  | 'finance'
  | 'hr'
  | 'language'
  | 'education'
  | 'hospitality'

export interface JobTitle {
  id: string
  family: TitleFamily
  names: { en: string; fr: string; it: string }
  /** Search words, most common first. The first ones are sent to sources that take a query. */
  terms: string[]
  /** Remotive category slug. */
  remotive?: string
}

export const JOB_TITLES: JobTitle[] = [
  // ---- software ----
  {
    id: 'software-engineer',
    family: 'software',
    names: { en: 'Software engineer', fr: 'Ingénieur logiciel', it: 'Ingegnere del software' },
    terms: [
      'software engineer',
      'software developer',
      'developer',
      'backend',
      'frontend',
      'full stack',
      'programmer',
      'développeur',
      'ingénieur logiciel',
      'sviluppatore',
      'programmatore',
      'softwareentwickler',
      'desarrollador'
    ],
    remotive: 'software-dev'
  },
  {
    id: 'frontend-developer',
    family: 'software',
    names: { en: 'Frontend developer', fr: 'Développeur front-end', it: 'Sviluppatore front-end' },
    terms: [
      'frontend',
      'front-end',
      'react',
      'web developer',
      'ui developer',
      'javascript developer',
      'développeur front',
      'sviluppatore front'
    ],
    remotive: 'software-dev'
  },
  {
    id: 'backend-developer',
    family: 'software',
    names: { en: 'Backend developer', fr: 'Développeur back-end', it: 'Sviluppatore back-end' },
    terms: [
      'backend',
      'back-end',
      'api developer',
      'node.js developer',
      'java developer',
      'python developer',
      'développeur back',
      'sviluppatore back'
    ],
    remotive: 'software-dev'
  },
  {
    id: 'full-stack-developer',
    family: 'software',
    names: {
      en: 'Full stack developer',
      fr: 'Développeur full stack',
      it: 'Sviluppatore full stack'
    },
    terms: [
      'full stack',
      'fullstack',
      'full-stack',
      'web developer',
      'software developer',
      'développeur full stack',
      'sviluppatore full stack'
    ],
    remotive: 'software-dev'
  },
  {
    id: 'web-developer',
    family: 'software',
    names: { en: 'Web developer', fr: 'Développeur web', it: 'Sviluppatore web' },
    terms: [
      'web developer',
      'wordpress developer',
      'php developer',
      'frontend',
      'développeur web',
      'sviluppatore web',
      'webentwickler'
    ],
    remotive: 'software-dev'
  },
  {
    id: 'mobile-developer',
    family: 'software',
    names: { en: 'Mobile developer', fr: 'Développeur mobile', it: 'Sviluppatore mobile' },
    terms: [
      'mobile developer',
      'ios developer',
      'android developer',
      'flutter',
      'react native',
      'développeur mobile',
      'sviluppatore mobile'
    ],
    remotive: 'software-dev'
  },
  {
    id: 'devops-engineer',
    family: 'software',
    names: { en: 'DevOps engineer', fr: 'Ingénieur DevOps', it: 'Ingegnere DevOps' },
    terms: [
      'devops',
      'site reliability',
      'sre',
      'platform engineer',
      'cloud engineer',
      'infrastructure engineer',
      'ingénieur devops'
    ],
    remotive: 'devops'
  },
  {
    id: 'qa-engineer',
    family: 'software',
    names: { en: 'QA / test engineer', fr: 'Ingénieur QA / testeur', it: 'QA / tester' },
    terms: [
      'qa engineer',
      'quality assurance',
      'test engineer',
      'tester',
      'sdet',
      'test automation',
      'testeur',
      'collaudatore'
    ],
    remotive: 'qa'
  },
  {
    id: 'game-developer',
    family: 'software',
    names: {
      en: 'Game developer',
      fr: 'Développeur de jeux vidéo',
      it: 'Sviluppatore di videogiochi'
    },
    terms: [
      'game developer',
      'unity developer',
      'unreal',
      'gameplay programmer',
      'développeur jeux'
    ],
    remotive: 'software-dev'
  },
  {
    id: 'software-intern',
    family: 'software',
    names: {
      en: 'Software engineering intern',
      fr: 'Stagiaire développeur',
      it: 'Stagista sviluppatore'
    },
    terms: [
      'software intern',
      'developer intern',
      'engineering intern',
      'internship software',
      'stage développeur',
      'stagiaire développeur',
      'stage sviluppatore',
      'tirocinio sviluppatore',
      'werkstudent software',
      'praktikum software'
    ],
    remotive: 'software-dev'
  },
  // ---- data / AI ----
  {
    id: 'data-analyst',
    family: 'data',
    names: { en: 'Data analyst', fr: 'Analyste de données', it: 'Data analyst' },
    terms: [
      'data analyst',
      'business intelligence',
      'bi analyst',
      'analytics',
      'analyste de données',
      'analista dati'
    ],
    remotive: 'data'
  },
  {
    id: 'data-scientist',
    family: 'data',
    names: { en: 'Data scientist', fr: 'Data scientist', it: 'Data scientist' },
    terms: ['data scientist', 'machine learning', 'data science', 'statistician'],
    remotive: 'data'
  },
  {
    id: 'data-engineer',
    family: 'data',
    names: { en: 'Data engineer', fr: 'Ingénieur données', it: 'Data engineer' },
    terms: ['data engineer', 'etl', 'analytics engineer', 'big data', 'ingénieur data'],
    remotive: 'data'
  },
  {
    id: 'ml-engineer',
    family: 'data',
    names: {
      en: 'Machine learning / AI engineer',
      fr: 'Ingénieur IA / ML',
      it: 'Ingegnere AI / ML'
    },
    terms: [
      'machine learning engineer',
      'ai engineer',
      'ml engineer',
      'llm',
      'deep learning',
      'ingénieur ia',
      'ingegnere ai'
    ],
    remotive: 'data'
  },
  // ---- IT ----
  {
    id: 'it-support',
    family: 'it',
    names: {
      en: 'IT support / helpdesk',
      fr: 'Support informatique / helpdesk',
      it: 'Supporto IT / helpdesk'
    },
    terms: [
      'it support',
      'helpdesk',
      'help desk',
      'service desk',
      'desktop support',
      'technicien support',
      'technicien informatique',
      'tecnico informatico',
      'supporto it'
    ],
    remotive: 'customer-support'
  },
  {
    id: 'sysadmin',
    family: 'it',
    names: {
      en: 'System administrator',
      fr: 'Administrateur système',
      it: 'Amministratore di sistema'
    },
    terms: [
      'system administrator',
      'sysadmin',
      'network administrator',
      'administrateur système',
      'sistemista',
      'amministratore di sistema'
    ],
    remotive: 'devops'
  },
  {
    id: 'cybersecurity',
    family: 'it',
    names: {
      en: 'Cybersecurity analyst',
      fr: 'Analyste cybersécurité',
      it: 'Analista cybersecurity'
    },
    terms: [
      'security analyst',
      'cybersecurity',
      'soc analyst',
      'security engineer',
      'pentester',
      'cybersécurité',
      'sicurezza informatica'
    ],
    remotive: 'devops'
  },
  // ---- customer support ----
  {
    id: 'customer-support',
    family: 'support',
    names: {
      en: 'Customer support agent',
      fr: 'Conseiller service client',
      it: 'Operatore assistenza clienti'
    },
    terms: [
      'customer support',
      'customer service',
      'customer care',
      'support agent',
      'customer experience',
      'support specialist',
      'service client',
      'conseiller clientèle',
      'assistenza clienti',
      'operatore customer care',
      'kundenservice',
      'atención al cliente'
    ],
    remotive: 'customer-support'
  },
  {
    id: 'technical-support',
    family: 'support',
    names: { en: 'Technical support specialist', fr: 'Support technique', it: 'Supporto tecnico' },
    terms: [
      'technical support',
      'support engineer',
      'tech support',
      'application support',
      'product support',
      'support technique',
      'supporto tecnico'
    ],
    remotive: 'customer-support'
  },
  {
    id: 'customer-success',
    family: 'support',
    names: {
      en: 'Customer success manager',
      fr: 'Customer success manager',
      it: 'Customer success manager'
    },
    terms: [
      'customer success',
      'account manager',
      'client success',
      'onboarding specialist',
      'chargé de clientèle'
    ],
    remotive: 'customer-support'
  },
  {
    id: 'call-center',
    family: 'support',
    names: { en: 'Call center agent', fr: 'Téléconseiller', it: 'Operatore call center' },
    terms: [
      'call center',
      'call centre',
      'contact center',
      'téléconseiller',
      'operatore call center',
      'operatore telefonico',
      'callcenter agent'
    ],
    remotive: 'customer-support'
  },
  {
    id: 'multilingual-support',
    family: 'support',
    names: {
      en: 'Multilingual customer support',
      fr: 'Support client multilingue',
      it: 'Assistenza clienti multilingue'
    },
    terms: [
      'multilingual',
      'french speaking',
      'italian speaking',
      'arabic speaking',
      'customer service french',
      'customer support italian',
      'support client',
      'assistenza clienti'
    ],
    remotive: 'customer-support'
  },
  // ---- design / product ----
  {
    id: 'ux-ui-designer',
    family: 'design',
    names: { en: 'UX / UI designer', fr: 'Designer UX / UI', it: 'Designer UX / UI' },
    terms: [
      'ux designer',
      'ui designer',
      'product designer',
      'ux/ui',
      'web designer',
      'designer ux'
    ],
    remotive: 'design'
  },
  {
    id: 'graphic-designer',
    family: 'design',
    names: { en: 'Graphic designer', fr: 'Graphiste', it: 'Grafico' },
    terms: ['graphic designer', 'visual designer', 'graphiste', 'grafico', 'grafikdesigner'],
    remotive: 'design'
  },
  {
    id: 'product-manager',
    family: 'product',
    names: { en: 'Product manager', fr: 'Chef de produit', it: 'Product manager' },
    terms: ['product manager', 'product owner', 'chef de produit'],
    remotive: 'product'
  },
  {
    id: 'project-manager',
    family: 'product',
    names: { en: 'Project manager', fr: 'Chef de projet', it: 'Project manager' },
    terms: [
      'project manager',
      'scrum master',
      'project coordinator',
      'chef de projet',
      'responsabile di progetto'
    ],
    remotive: 'project-management'
  },
  // ---- marketing / sales ----
  {
    id: 'digital-marketing',
    family: 'marketing',
    names: {
      en: 'Digital marketing specialist',
      fr: 'Chargé de marketing digital',
      it: 'Specialista marketing digitale'
    },
    terms: [
      'digital marketing',
      'marketing specialist',
      'seo',
      'social media',
      'content marketing',
      'marketing digital',
      'marketing digitale'
    ],
    remotive: 'marketing'
  },
  {
    id: 'content-writer',
    family: 'marketing',
    names: { en: 'Content writer / copywriter', fr: 'Rédacteur web', it: 'Copywriter' },
    terms: ['content writer', 'copywriter', 'technical writer', 'rédacteur', 'redattore'],
    remotive: 'writing'
  },
  {
    id: 'sales-representative',
    family: 'sales',
    names: { en: 'Sales representative', fr: 'Commercial', it: 'Addetto alle vendite' },
    terms: [
      'sales representative',
      'sales development',
      'sdr',
      'business development',
      'account executive',
      'commercial',
      'venditore',
      'addetto vendite'
    ],
    remotive: 'sales-business'
  },
  // ---- office ----
  {
    id: 'administrative-assistant',
    family: 'admin',
    names: {
      en: 'Administrative assistant',
      fr: 'Assistant administratif',
      it: 'Assistente amministrativo'
    },
    terms: [
      'administrative assistant',
      'office assistant',
      'virtual assistant',
      'executive assistant',
      'assistant administratif',
      'assistente amministrativo',
      'impiegato amministrativo'
    ],
    remotive: 'all-others'
  },
  {
    id: 'data-entry',
    family: 'admin',
    names: { en: 'Data entry clerk', fr: 'Opérateur de saisie', it: 'Addetto inserimento dati' },
    terms: [
      'data entry',
      'back office',
      'opérateur de saisie',
      'inserimento dati',
      'data entry clerk'
    ],
    remotive: 'all-others'
  },
  {
    id: 'accountant',
    family: 'finance',
    names: { en: 'Accountant', fr: 'Comptable', it: 'Contabile' },
    terms: ['accountant', 'bookkeeper', 'accounting', 'comptable', 'contabile', 'buchhalter'],
    remotive: 'finance'
  },
  {
    id: 'hr-recruiter',
    family: 'hr',
    names: { en: 'HR / recruiter', fr: 'RH / recruteur', it: 'HR / recruiter' },
    terms: [
      'recruiter',
      'talent acquisition',
      'hr generalist',
      'human resources',
      'recruteur',
      'risorse umane'
    ],
    remotive: 'human-resources'
  },
  // ---- languages / teaching ----
  {
    id: 'translator',
    family: 'language',
    names: {
      en: 'Translator / interpreter',
      fr: 'Traducteur / interprète',
      it: 'Traduttore / interprete'
    },
    terms: ['translator', 'interpreter', 'localization', 'traducteur', 'traduttore', 'übersetzer'],
    remotive: 'writing'
  },
  {
    id: 'teacher-tutor',
    family: 'education',
    names: { en: 'Teacher / tutor', fr: 'Enseignant / tuteur', it: 'Insegnante / tutor' },
    terms: [
      'teacher',
      'tutor',
      'language teacher',
      'english teacher',
      'enseignant',
      'professeur',
      'insegnante',
      'docente'
    ],
    remotive: 'all-others'
  },
  // ---- hospitality / retail ----
  {
    id: 'receptionist',
    family: 'hospitality',
    names: { en: 'Receptionist', fr: 'Réceptionniste', it: 'Receptionist' },
    terms: ['receptionist', 'front desk', 'front office', 'réceptionniste', 'addetto reception'],
    remotive: 'all-others'
  },
  {
    id: 'sales-assistant',
    family: 'hospitality',
    names: { en: 'Retail sales assistant', fr: 'Vendeur en magasin', it: 'Commesso' },
    terms: [
      'sales assistant',
      'retail',
      'store associate',
      'cashier',
      'vendeur',
      'commesso',
      'addetto vendita'
    ],
    remotive: 'all-others'
  }
]

const norm = (s: string): string => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').trim()

/** The standard title a target label refers to, in any of its languages. */
export function findTitle(label: string): JobTitle | undefined {
  const l = norm(label)
  if (!l) return undefined
  return (
    JOB_TITLES.find((t) => t.id === l || Object.values(t.names).some((n) => norm(n) === l)) ??
    JOB_TITLES.find((t) => norm(t.terms[0] ?? '') === l)
  )
}

/** Name of a title in the UI language, English otherwise. */
export function titleName(t: JobTitle, lang: string): string {
  return t.names[lang as keyof JobTitle['names']] ?? t.names.en
}
