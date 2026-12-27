import { nativeLinkPath } from "../utils/deepLinks";

export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }) {
  return nativeLinkPath(path, initial);
}
