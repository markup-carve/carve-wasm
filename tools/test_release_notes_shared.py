"""Coverage for a release with two breaking entries from one PR."""

import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("release_notes", Path(__file__).with_name("check-release-notes.py"))
notes = importlib.util.module_from_spec(spec)
spec.loader.exec_module(notes)

REPO = "markup-carve/carve-wasm"
TAG = "v0.2.0"
CHANGELOG = """## [0.2.0]

### Breaking

- Change the API (#200).
- Keep the writer with a new registry (#200).

## [0.1.12]

- Old release.
"""
FOOTER = "**Full Changelog**: https://github.com/markup-carve/carve-wasm/compare/v0.1.12...v0.2.0"


class SharedReferenceTest(unittest.TestCase):
    def test_explicit_entries_pass(self):
        body = "### Breaking\n\n- Change the API (#200).\n- Keep the writer with a new registry (#200).\n\n" + FOOTER
        notes.check_release(CHANGELOG, {"tag_name": TAG, "body": body}, REPO, TAG)

    def test_relative_changelog_link_resolves_before_matching(self):
        changelog = CHANGELOG.replace("Change the API (#200).", "Change the [API](docs/api.md) (#200).")
        body = ("- Change the [API](https://github.com/markup-carve/carve-wasm/blob/v0.2.0/docs/api.md) (#200).\n"
                "- Keep the writer with a new registry (#200).\n\n" + FOOTER)
        notes.check_release(changelog, {"tag_name": TAG, "body": body}, REPO, TAG)

    def test_prefix_entry_is_not_covered_by_longer_bullet(self):
        changelog = CHANGELOG.replace(
            "- Keep the writer with a new registry (#200).",
            "- Change the API (#200). Also remove aliases.")
        body = "### Breaking\n\n- Change the API (#200). Also remove aliases.\n\n" + FOOTER
        with self.assertRaisesRegex(ValueError, "must quote it"):
            notes.check_release(changelog, {"tag_name": TAG, "body": body}, REPO, TAG)

    def test_one_entry_cannot_cover_both(self):
        body = "### Breaking\n\n- Change the API (#200).\n\n" + FOOTER
        with self.assertRaisesRegex(ValueError, "must quote it"):
            notes.check_release(CHANGELOG, {"tag_name": TAG, "body": body}, REPO, TAG)


if __name__ == "__main__":
    unittest.main()
