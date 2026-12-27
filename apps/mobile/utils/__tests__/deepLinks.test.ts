import { nativeLinkPath } from "../deepLinks";

it.each(["linkora://post/42", "https://linkora.social/post/42", "/post/42"])(
  "defers only cold launches for %s",
  (url) => {
    expect(nativeLinkPath(url, true)).toBe("/?launchPost=42");
    expect(nativeLinkPath(url, false)).toBe("/post/42");
  }
);

it.each(["%", "%2F", "..", "a/b", ""])("falls back for invalid post %s", (id) => {
  expect(nativeLinkPath("linkora://post/" + id, true)).toBe("/feed");
});
