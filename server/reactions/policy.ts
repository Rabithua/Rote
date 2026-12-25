import mainJson from '../json/main.json';

export const presetReactions = mainJson.preReactions;
export const anonymousPreReactions = mainJson.anonymousPreReactions;

const presetReactionSet = new Set<string>(presetReactions);
const anonymousReactionSet = new Set<string>(anonymousPreReactions);

export function isPresetReaction(type: string): boolean {
  return presetReactionSet.has(type);
}

export function isAnonymousReactionAllowed(type: string): boolean {
  return anonymousReactionSet.has(type);
}

export function mayAddReaction(
  isAuthenticated: boolean,
  type: string,
  allowCustomReactions = false
): boolean {
  if (!isAuthenticated) {
    return isAnonymousReactionAllowed(type);
  }
  return allowCustomReactions ? true : isPresetReaction(type);
}
