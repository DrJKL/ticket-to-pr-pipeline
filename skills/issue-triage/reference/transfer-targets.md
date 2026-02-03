# Transfer Targets

When issues are filed in the wrong repo, transfer them rather than closing.

## Command

```bash
gh issue transfer <issue-number> <target-repo>
```

## Common Transfer Targets

### ComfyUI Ecosystem

| Issue Type       | Transfer To                 | Signals                                             |
| ---------------- | --------------------------- | --------------------------------------------------- |
| Backend/Python   | `Comfy-Org/ComfyUI`         | Model loading, Python errors, execution engine, API |
| Manager (legacy) | `Comfy-Org/ComfyUI-Manager` | ComfyUI-Manager custom node, legacy install         |
| Desktop app      | `Comfy-Org/desktop`         | Electron, desktop-specific, installer               |

### Manager Disambiguation

The Manager exists in two forms:

- **Integrated Manager** (Desktop): Frontend issue → keep in frontend repo
- **Legacy Manager** (custom node): Transfer to `Comfy-Org/ComfyUI-Manager`

**How to tell:**

- User on Desktop app → integrated (frontend issue)
- User mentions "ComfyUI-Manager custom node" → legacy (transfer)
- User mentions manual pip install → likely legacy (transfer)

## Transfer Notice Template

```markdown
This appears to be a [backend/manager/desktop] issue rather than a frontend bug.
Transferring to [target-repo] for proper handling.
```

## Example Transfers

```bash
# Backend issue (Python/execution)
gh issue transfer 7960 Comfy-Org/ComfyUI

# Legacy manager issue
gh issue transfer 8100 Comfy-Org/ComfyUI-Manager

# Desktop-specific issue
gh issue transfer 8200 Comfy-Org/desktop
```

## Signals by Target

### → Comfy-Org/ComfyUI (Backend)

- Stack traces with Python
- Model loading errors
- Execution/queue errors
- API endpoint issues
- Node execution (not rendering)
- ComfyUI server errors

### → Comfy-Org/ComfyUI-Manager (Legacy)

- Manager installation issues
- Custom node installation via Manager
- Manager UI issues (not Desktop integrated)
- "ComfyUI-Manager" mentioned explicitly

### → Comfy-Org/desktop

- Electron errors
- Desktop app installation
- macOS/Windows-specific app issues
- Auto-update problems
- Desktop menu/chrome issues

## Don't Transfer - Keep in Frontend

- Canvas/graph rendering
- Node UI/widgets
- Workflow save/load (JSON handling)
- Keyboard shortcuts
- Sidebar/panel UI
- Settings panel
- Theme/styling issues
