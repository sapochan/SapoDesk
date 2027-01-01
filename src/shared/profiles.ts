export type LocalProfile = { id: string; name: string }
export type ProfileList = { active: string; profiles: LocalProfile[]; archived?: LocalProfile[]; warning?: string }

export const principalProfile = 'principal'
export const profileNameLimit = 60
