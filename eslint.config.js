import tseslint from 'typescript-eslint'

export default tseslint.config(
  { ignores: ['dist', 'dist-profile', 'public'] },
  ...tseslint.configs.recommended,
)
