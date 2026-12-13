# Working on Drifter Harmony

Keep public changes in this repository. For a new version, start from the latest `main`, make a focused branch, and add a short entry to the changelog. Include both English and Chinese strings with interface changes.

Run `node --test` and `node build.cjs`. Check the generated demo at desktop and phone widths. Try switching languages while a track is soloed, importing a project, changing arrangements and exporting. For changes to harmony or vocal synthesis, compare the same input at matched loudness. Describe both improvements and regressions.

Review the staged diff for personal information before pushing. Use synthetic examples in tests. Keep personal recordings, exported projects, tokens and build artifacts outside Git. Submit a pull request and review its Vercel preview. Merging to `main` publishes the tested build through Vercel. Tag the release on GitHub so its source stays easy to locate.
