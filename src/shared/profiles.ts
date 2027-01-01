export type LocalProfile = { id: string; name: string }
export type ProfileList = { active: string; profiles: LocalProfile[] }

export const principalProfile = 'principal'
export const profileNameLimit = 60
