/** Kuro-sensei serves exactly one person. */
export function isOwner(userId: string, ownerId: string | undefined): boolean {
  return ownerId !== undefined && userId === ownerId;
}
