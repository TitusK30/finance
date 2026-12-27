# What a backup holds

The readable copy of `BACKUP_REGISTRY` and `SETTINGS_REGISTRY` in `src/data-safety.js`. `test-public/backup.test.js` fails when the code stores something that is not listed there and here.

- **Back up everything** copies every `finance_` entry the phone holds except the ones under "Does not travel". An entry nobody listed still travels.
- **Restore** on an empty phone puts every entry back letter for letter. The whole settings object travels as one piece, so its nested fields cannot be left behind.
- Two ways back: the backup file, and the relay's own daily copy (same contents, never the app key).

## Travels (in the file, put back by a restore)

| Entry | What it is |
|---|---|
| `finance_os_settings` | All settings: see SETTINGS_REGISTRY |
| `finance_os_transactions` | Every saved charge, the accounts they belong to and the place in the bank's list |
| `finance_os_bill_marks` | Charges marked as bills by hand |
| `finance_os_recurring_dismissed` | Recurring suggestions you dismissed |
| `finance_price_changes_ignored` | Price changes you ignored |
| `finance_alerts_dismissed` | Alerts you dismissed |
| `finance_os_bills_filter` | Bills filter and sort |
| `finance_outlook_mode` | Left to spend: even or by budget |
| `finance_outlook_open` | Left to spend tile open or closed |
| `finance_playbook_open` | Card playbook tile open or closed |
| `finance_review_hidden_month` | The month Month in review was hidden |
| `finance_os_hide_start_here` | Finish setting up card hidden |
| `finance_balance_snapshots` | Daily balances (14 days) behind the change triangles |
| `finance_os_holdings_history` | Daily investment totals; the bank cannot send these again |
| `finance_os_holdings` | Investment holdings from the last refresh |
| `finance_card_logos` | Bank logos per card |
| `finance_always_live_balances` | Live balances switch |
| `finance_sync_on` | Share with my spouse switch |
| `finance_relay_address` | Relay address (opens nothing without the app key). A phone that is already connected keeps its own |
| `finance_os_settings_file_name` | Name of the last settings file loaded |
| `finance_os_setup_done` | Guided set-up finished |
| `finance_auto_setup_ms` | When the bank history was first read, so it is not read over your edits again |
| `finance_auto_maintain_day` | Day of the last daily upkeep |
| `finance_before_auto_setup` | Settings before the bank filled them in (its Undo) |
| `finance_checking_bank_days` | The bank's own checking balance per day (30 days) |
| `finance_checking_held_days` | Card payments held back from checking, per day (30 days) |
| `finance_card_payments_not_counted` | Card payments you said not to take off checking |
| `finance_balance_times` | When each account's balance was last read |
| `finance_card_payments_left_checking` | Card payments found gone from checking |
| `finance_last_refresh_ms` | Time of the last refresh |
| `finance_last_live_balance_day` | Day of the last live balance |
| `finance_logos_backfilled` | Old charges already have logos |
| `finance_os_last_backup_ms` | Time of the last backup |
| `finance_sync_state` | What household sync last saw; a restore re-dates it so newer shared changes are never overwritten by accident |

Also in the file, outside the entries: `notification_choices` (the switches, reminder time and quiet hours of Phone notifications), whether notifications and a PIN were on (so the app can remind you), the format number, the time saved and a checksum.

## Does not travel

| Entry | Why |
|---|---|
| `finance_relay_key` | A secret. In a backup file you save while Include my connection is on (it starts on); never in the relay's own copy or household sync |
| `finance_push_device` | This phone's own notification id and secret. Its switches, reminder time and quiet hours do travel, as notification_choices |
| `finance_os_pin` | A 4-digit PIN could be guessed from the file. Set it again |
| `finance_transactions_pulled` | Tied to this phone's last pull. A restore clears it so the bank is asked for everything since the backup |
| `finance_os_before_refresh` | Scratch copy for Undo last refresh. A restore clears it so Undo cannot mix two sets of data |
| `finance_settings_damaged_copy` | Scratch copy of unreadable settings |
| `finance_backup_phone_id` | Names this phone's own backup slot on the relay; two phones must not share one |
| `finance_cloud_backup_ms` | When this phone last saved to the relay; a reinstalled phone should save again soon |
| `finance_link_started` | A bank sign-in open right now; over in hours |
| `finance_history_loading_ms` | A new login's older charges are still on their way to this phone |
| `finance_update_tried` | The last app update this phone tried |
| `finance_restore_undo_ms` | An Undo last restore copy exists on this phone |
| `finance_push_link`, `finance_restore_result` (sessionStorage) | Live for one reload |
| `finance-push-link` (cache) | The last tapped notification, good for 2 minutes |
| `finance-safety-copy` (IndexedDB) | The copy behind Undo last restore |

Never stored at all, by design: the Spending filter in use, purchases tried in Can I buy it?, overtime being tried, which goal or loan is open.

The app key is the one entry you choose: **Include my connection** starts on, so the saved file holds a secret and must be kept private. The relay's own copy and household sync never contain it.

## Lives on the relay, not on the phone

Bank logins (Plaid tokens, the retirement login too), the shared household set-up and the daily phone backups. Deleting the app does not touch them. A reinstalled phone needs the relay address and the app key (both in the file while Include my connection is on); then one refresh reads every login again. Restoring never opens Plaid Link and never links anything.

## Settings, part by part (all in `finance_os_settings`)

"Kept by a settings file" = what happens to the part when a settings file that lacks it is loaded.

| Part | What it is | Backup | Restore | Kept by a settings file |
|---|---|---|---|---|
| `settings_version` | Version of the settings format; older files upgrade themselves | yes | yes | yes |
| `starting_balances` | Checking and savings balances and their date | yes | yes | yes |
| `minimum_checking_floor` | Safety floor | yes | yes | yes |
| `paycheck` | Pay amount, schedule, payer words, regular check, one-time paychecks, savings split, what the bank last read | yes | yes | yes |
| `paycheck_breakdown` | Gross pay, taxes, benefits, retirement percents and funds | yes | yes | yes |
| `overtime` | Hours, hourly rate, overtime multiplier | yes | yes | yes |
| `pto` | Time-off buckets | yes | yes | yes |
| `credit_cards` | Cards, limits, close and due days, statements, what the bank last read | yes | yes | yes |
| `card_expirations` | Card expiry months | yes | yes | yes |
| `annual_card_fees` | Annual fees | yes | yes | yes |
| `other_cards` | Other cards | yes | yes | yes |
| `card_benefits` | Card benefits and how much is used | yes | yes | yes |
| `card_order` | Order of the cards | yes | yes | yes |
| `card_products` | Which product each card is | yes | yes | yes |
| `card_point_values` | What a point is worth | yes | yes | yes |
| `card_playbook_pins` | Card playbook: pinned cards | yes | yes | yes |
| `card_playbook_amounts` | Card playbook: your amounts | yes | yes | yes |
| `card_playbook_balance` | Card playbook: points or credit slider | yes | yes | yes |
| `card_playbook_manual` | Card playbook: your own plan | yes | yes | yes |
| `bill_card_choices` | Best card for each bill: your choices | yes | yes | yes |
| `credit_utilization` | Utilization goal, per card too | yes | yes | yes |
| `rewards` | Points programs, balances and hidden tiles | yes | yes | yes |
| `other_points` | Other points balances | yes | yes | yes |
| `points_order` | Order of the points tiles | yes | yes | yes |
| `monthly_bills_paid_from_checking` | Bills and expenses, known amounts, first and last month, matching words | yes | yes | yes |
| `subscriptions_charged_to_cards` | Subscriptions, known amounts, first and last month, matching words | yes | yes | yes |
| `optional_monthly_variable_spending_allowance` | Everyday spending in the forecast | yes | yes | yes |
| `loans` | Loans | yes | yes | yes |
| `car_loan` | The older single loan; still read | yes | yes | yes |
| `account_masks` | Which bank account is checking and savings (last 4 digits) | yes | yes | yes |
| `card_masks` | Which bank card is which (last 4 digits) | yes | yes | yes |
| `bank_seen_keys` | Bank finds already handled, so a deleted one stays gone | yes | yes | yes |
| `bank_suggestions` | New recurring charges waiting for an answer | yes | yes | yes |
| `bank_reading` | Which way bank lines are read (2 on a phone set up with the newer first set-up; absent before it) | yes | yes | yes |
| `other_paychecks` | A second job or a partner's pay | yes | yes | yes |
| `merchant_rules` | Keyword rules | yes | yes | yes |
| `transaction_categories` | Charges moved to another category | yes | yes | yes |
| `charge_splits` | Split charges | yes | yes | yes |
| `charge_notes` | Notes and tags on charges | yes | yes | yes |
| `charge_flags` | Who owes you, paid back, and doubles left out | yes | yes | yes |
| `duplicates_ok` | Doubles you said are both real | yes | yes | yes |
| `saved_filters` | Saved Spending filters | yes | yes | yes |
| `transfers_ignore_text` | Savings transfer words | yes | yes | yes |
| `category_budgets` | The oldest single budget set; still read | yes | yes | yes |
| `monthly_budgets` | Budgets per month | yes | yes | yes |
| `usual_budgets` | Usual budgets | yes | yes | yes |
| `budget_plan` | Planned budgets, gifts and trips | yes | yes | yes |
| `budget_order` | Order of the budgets | yes | yes | yes |
| `save_this_month` | What you want to save this month | yes | yes | yes |
| `savings_goals` | Goals | yes | yes | yes |
| `expected_money` | Money coming and going, typed paychecks | yes | yes | yes |
| `wishlist` | Things to buy | yes | yes | yes |
| `todo_items` | Old tasks (the task list was removed; the data is still kept and backed up) | yes | yes | yes |
| `credit_scores` | Credit scores | yes | yes | yes |
| `net_worth_history` | Net worth per day | yes | yes | yes |
| `manual_assets` | Assets and debts you typed | yes | yes | yes |
| `retirement` | Balance, birthday, salary, match, stock and plan | yes | yes | yes |
| `hsa` | HSA balance, contributions and listed items | yes | yes | yes |
| `transfer_advice_days` | How far the savings advice looks ahead | yes | yes | yes |
| `theme` | Theme: dark or light, style, which theme and your changes to it | yes | yes | yes |
| `my_themes` | Themes you saved under your own names | yes | yes | yes |
| `menu_order` | Menu order | yes | yes | yes |
| `menu_labels` | Menu names | yes | yes | yes |
| `hidden_tabs` | Hidden tabs | yes | yes | yes |
| `home_layout` | Home blocks | yes | yes | yes |
| `spending_layout` | Spending blocks | yes | yes | yes |
| `page_layouts` | Blocks on the other pages | yes | yes | yes |
| `notifications` | Alert choices | yes | yes | yes |
| `planner_layout` | Left over from the old Planner tab | yes | yes | yes |

## Gaps found and closed on 2026-12-24

| Gap | Fix |
|---|---|
| The app said "Backed up" even when a Home Screen app saved no file | The phone's share sheet first, then a download, then copy as text; it counts as a backup only after one of them went through |
| After a reinstall the app key was needed, and Cloudflare cannot show it again | Include my connection puts the address and key in the file (on unless switched off, with a warning to keep the file private); without it the app asks for the key only |
| After reconnecting, the app said "Next: Link a bank" even with logins linked (a second link costs money) | It counts the logins on the relay and says to tap Refresh |
| Phone notification choices were left out with the phone's secret | The choices travel, the secret does not |
| Restoring over a phone kept its "last pulled" times, so charges could stay missing for up to a day | Cleared by a restore |
| Undo last refresh after a restore brought back settings from before it | Cleared by a restore |
| No undo for a restore, no check for a damaged file | Safety copy with Undo last restore; checksum and content checks first |
| A full phone could be left with part of the backup | Written and read back; anything wrong puts the old entries back |
| Edits never shared before an old backup could beat the other phone's newer ones | They count from the day of the backup |
| With two phones on one relay, restore took the newest copy, whichever phone it was from | It asks which one |
| A settings file wiped any part missing from a hand-kept list (safety floor, everyday spending of 0, bills or pay when absent), and its version number could skip an upgrade | Any part the file lacks is kept, whatever its name; the file is upgraded first |
