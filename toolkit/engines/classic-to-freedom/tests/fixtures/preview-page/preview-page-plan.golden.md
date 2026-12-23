### Preview page (hover card)
- **Classic source:** mini page `ContactMiniPage` (the add mini page, which also shows the card) — modes view, add, from the schema's `MiniPageModes`
- **Freedom target:** `Contact_PreviewPage` on `BasePreviewPageTemplate` (group `PreviewPage`, taken from the parent), bound to the object through the RelatedPage addon key `PreviewPageSchemaUId` in the same addon write that carries the object's `Pages`
- **Decision:** build it — the user's answer (`choice: build`)

| Classic (view mode) | Freedom target | Status |
| --- | --- | --- |
| Header: record name `Name` (link to the record) | target component not defined by the preview contract | ⚠ open — no target yet |
| Menu button `CurrentContactCallButton` (Call) | icon-only `crt.CommunicationMenuButton` in `ActionButtonsContainer` — `iconPosition: "only-icon"`, `icon: "call-button-icon"`, caption kept as the tooltip, `recordId: "$Id"` | ◐ provisional — the view-mode look is not defined |
| Menu button `CurrentContactEmailButton` (Email) | icon-only `crt.CommunicationMenuButton` in `ActionButtonsContainer` — `iconPosition: "only-icon"`, `icon: "email-button-icon"`, caption kept as the tooltip, `kind: "email"`, `recordId: "$Id"` | ◐ provisional — the view-mode look is not defined |
| Menu button `CurrentContactLinkedEntityButton` (Linked records) | icon-only `crt.Button` in `ActionButtonsContainer` — `iconPosition: "only-icon"`, `icon: "add-button-icon"`, caption kept as the tooltip, `clickMode: "menu"`; its menu items: target component not defined by the preview contract | ⚠ open — no target yet |
| Header: avatar `MiniPhoto` | target component not defined by the preview contract | ⚠ open — no target yet |
| Field `JobViewValue` (virtual attribute) | `crt.FieldView` bound to `$JobViewValue` in the page's main container; page code fills the value, no column of the object holds it — port the method that sets it | ⚠ page code |
| Field `Account` | `crt.FieldView` bound to `$Account` in the page's main container | ◐ provisional — the view-mode look is not defined |
| Field `Owner` shown when `isOwnerExist` | `crt.FieldView` bound to `$Owner` in the page's main container; the condition is page code — carry it through the behaviour analysis | ⚠ page code |
| Menu button `OwnerCallButton` (Call of `Owner`) shown when `isOwnerExist` | icon-only `crt.CommunicationMenuButton` — `iconPosition: "only-icon"`, `icon: "call-button-icon"`, caption kept as the tooltip, `recordId: "$Owner"`; where it sits next to the field: target component not defined by the preview contract; the condition is page code — carry it through the behaviour analysis | ⚠ open — no target yet |
| Menu button `OwnerEmailButton` (Email of `Owner`) shown when `isOwnerExist` | icon-only `crt.CommunicationMenuButton` — `iconPosition: "only-icon"`, `icon: "email-button-icon"`, caption kept as the tooltip, `recordId: "$Owner"`; where it sits next to the field: target component not defined by the preview contract; the condition is page code — carry it through the behaviour analysis | ⚠ open — no target yet |
| Local time `TimezoneMiniContactPage` | target component not defined by the preview contract | ⚠ open — no target yet |
| Empty fields hidden (every card cell whose columns are all empty) | `crt.FieldView` hides an empty value and an all-empty container at run time — write no per-field binding or converter for it | ◐ provisional — the view-mode look is not defined |

> Rows marked open have no Freedom UI target in the preview contract yet: build the page with its fields, keep each open row listed as not built, and do not substitute a component of your own.
