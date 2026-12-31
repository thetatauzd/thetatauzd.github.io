/**
 * The text of Officer help (help.html; js/help.js draws it). Change a button on a page: change it here too.
 * scripts/help-tests.js fails when a name in **bold** is not on the page the step is about.
 *
 *   guide  { id, title, who, tasks }          who: the positions that see it first, under "Your part"; [] is for everybody
 *   task   { title, page, steps, notes, by, done }
 *          page: the portal page it is done on (its button, and the Help link of that page); by: whose step it is;
 *          done: which mark the step gets by itself in "Start a new semester" (progress in help.js): Done, or what is left
 *   text   **a button or heading**, as it reads on the page; "..." stands for a part that changes
 *          [words](page), [words](#guide) or [words](https://...)
 *          {now} {next} {last}: the running semester, the one after it and the one before it. Never type a semester.
 *          In "Start a new semester" {next} is the one being started, also in the weeks after Start. Write {last} only inside the
 *          name of a button or a heading: in a sentence it is "last semester", or "the old semester" in "Start a new semester".
 * One thing to do per step, in plain words. This file is public: no names, phone numbers, passwords or private emails.
 */
(function (global) {
  'use strict';
  global.HelpGuides = [
    { id: 'semester', title: 'Start a new semester', who: ['regent', 'vice_regent', 'standards_chair', 'treasurer', 'scribe', 'marshal', 'corresponding_secretary'], tasks: [
      { title: 'Decide all service and PD hours', page: 'service', by: 'Service and PD chairs', done: 'hours', steps: [
          'Tell the chapter in good time which day is the last one to send hours for the old semester.',
          'Approve or deny every entry under **To review**.',
          'Do the same on [Review PD hours](pd-hours).'
        ], notes: [
          'Hours that still wait at the start count as missing: the brother carries demerits into {next}.'
        ] },
      { title: 'Finalize the old semester', page: 'semester', by: 'Regent', done: 'window', steps: [
          'Once every service and PD hour is decided, go to the card **Finalize {last}**. It can be done from two weeks before the last day on.',
          'Press **Finalize the semester** and confirm. Nobody can send hours for the old semester any more, and the update window for {next} opens.',
          'Tell the chapter: the portal now asks everybody for their update first, officers too.'
        ], notes: [
          'It does not start {next}. That is a later step.',
          'An hour was forgotten? Press **Let brothers send hours again**, or add it yourself under **Credit hours in bulk** on [Review service hours](service).',
          'Nothing opened the window and {next} is about to start? Open it by hand under **Brother updates**. After the start it is too late.'
        ] },
      { title: 'Get an update from everybody', page: 'brother-updates', by: 'Corresponding Secretary', done: 'updates', steps: [
          'Remind everybody under **Not sent yet** each week. For somebody who cannot do it, press **Fill in for them**.',
          'Record the votes under **Early Alumnus requests**. How: [Decide an Early Alumnus request](#people).',
          'Under **Brother List**, check the changes and press **Update Brother List (...)**.'
        ], notes: [
          'Most important: everybody who is on Co-op or Abroad. The start only brings back people whose update says so.'
        ] },
      { title: 'Save the last rolls and publish the minutes', page: 'attendance', by: 'Scribe', done: 'rolls', steps: [
          'Open every event that says **not taken**, mark it and press **Save attendance**.',
          'Did an event not take place? Press **Edit or remove this event**, then **Remove event**.',
          'On [Write minutes](minutes-edit), open every draft and press **Look it over and publish**.',
          'Take the tick off **Email it to ... brothers** unless everybody should get these minutes by email now. Then press **Publish**.'
        ], notes: [
          'After the start, the rolls and minutes of the old semester can never be saved.'
        ] },
      { title: 'Rule on every excuse', page: 'standards-board', by: 'Standards Chair', done: 'excuses', steps: [
          'Under **Excuse requests**, approve or deny everything under **To decide**.'
        ], notes: [
          'Do it before the start. Afterwards this page only shows the new semester.'
        ] },
      { title: 'Settle the money of the old semester', page: 'treasurer', by: 'Treasurer', done: 'money', steps: [
          'Record every payment that came in.',
          'Under **Balances**, pick **Dues to fix**. Tap each person and do what the note there says.',
          'Pick **Owing** and remind the people who are left.'
        ], notes: [
          'Want the list as a spreadsheet? Press **Export to Excel** before the start.',
          'What is unpaid at the start moves to {next} as one charge. It can be waived then, but not taken back.',
          'Each step in detail: [Treasurer](#treasurer).'
        ] },
      { title: 'Bring the accounts up to date', page: 'admin', by: 'An admin', done: 'accounts', steps: [
          'Approve the sign-ups under **Pending approval**.',
          'Every pledge of the old semester who is initiated: set **Status** to **Active**, **pledged {last}**. Somebody who pledged a semester earlier: pick the choice with **(initiated late)**.',
          'Give the new officers their positions first. Then take the old ones away, also from everybody who graduates.'
        ], notes: [
          'An admin is the Regent, the Vice-Regent, the Standards Chair, or somebody made admin by hand, such as the Technology Chair.',
          'Leave people on Co-op or Abroad as they are. Made Active now, they would carry demerits for hours they did not owe.',
          'Each step in detail: [People joining, leaving and changing](#people).'
        ] },
      { title: 'Check the dates and press Preview', page: 'semester', by: 'An admin', done: 'start', steps: [
          'From January 1 or August 1 on, go to **Start a new semester**.',
          'Leave **Starts** as it is: hours from the break then count. Check **Ends** against the university calendar.',
          'Leave both boxes ticked and press **Preview**. It changes nothing.',
          'Settle what it lists under **Still open in {last}**. Each line links to its page. Then press **Preview** again.'
        ], notes: [
          'The start charges no dues. The Treasurer does that later, when the national invoice is there.',
          'Service and PD hours from before **Starts** are refused, so do not pick a day that is too late.',
          'Leaving this page can reset the dates and ticks. Open other pages in a new tab, or check the dates and ticks again before the last Preview.'
        ] },
      { title: 'Read every name in the Preview', page: 'semester', by: 'An admin', done: 'start', steps: [
          '**Start at 0: pledged {last}**: every new brother who pledged in the old semester has to be here. Somebody missing? Set **Pledged in** on [User management](admin).',
          '**Still pledges**: only people whose initiation is still to come. Initiated already? Make them Active on [User management](admin).',
          '**Carry demerits in**: everybody short on hours. Take the tick off for somebody who did not owe them, for example after Co-op.',
          'Somebody in that list pledged in the old semester? Press **Pledged {last}: start at 0** next to their name.',
          'The status changes: check each new status, above all everybody who becomes Alumni.',
          '**Still Co-op or Abroad: no update sent**: they stay away. Is somebody back? Fill in their update on [Brother updates](brother-updates).',
          '**Alumni who still have access**: take their positions away on [User management](admin).',
          'Changed something? Press **Preview** again and read it once more, the dates and ticks too.'
        ], notes: [
          'Somebody who pledged earlier and was initiated late does not belong under **Start at 0**: they owed all hours.',
          'Somebody becomes Alumni but does not graduate? That needs an Early Alumnus vote. Ask them before the start.',
          'Somebody is listed as graduated but stays? Fill in their update with the new graduation semester on [Brother updates](brother-updates).'
        ] },
      { title: 'Start {next}', page: 'semester', by: 'An admin', done: 'start', steps: [
          'Ask the other officers to finish what they are saving, above all the Treasurer.',
          'Press **Start the semester** right after the last Preview, read the question and confirm.',
          'Wait until the page reloads by itself and shows {next}.',
          'Tell everybody who has the portal open to reload it.'
        ], notes: [
          'Best on a Thursday. Once the weekly emails are on, they go out on Wednesday evening, and what changed between that and the start is emailed to nobody.',
          'It cannot be undone. Only the first and last day can be corrected, with **Change the dates**.',
          'No **Start the semester** button? Press **Preview**. If it still does not show, the page says why: a wrong date, or only an admin can start.',
          'It says the status changes cannot be read? Reload the page and press **Preview** again.',
          'It asks for a new Preview? Something changed since the last one, and nothing was started. Press **Preview** and read it again.'
        ] },
      { title: 'Apply the answers that come in after the start', page: 'brother-updates', by: 'An admin', done: 'apply', steps: [
          'Look under **Status changes to apply** each week, until everybody has sent their update.',
          'Press **Apply** next to each name.'
        ], notes: [
          'Until then they keep their old status for the roll, the dues and votes.',
          'A pledge is initiated only now? See [People joining, leaving and changing](#people).'
        ] },
      { title: 'Put the events of {next} on the site', page: 'semester', by: 'Scribe', done: 'events', steps: [
          'Make sure chapters, rush, initiation and philanthropy are on the chapter\'s Google calendar.',
          'Once {next} is started, press **Get events from the calendar**.',
          'Go through the list. A row without a tick says why. Press **edit**, correct it, then tick it: only ticked rows are saved.',
          'Is one missing? Open **... on the calendar, without demerits**, press **add to the list** next to it and pick its type. Or press **+ Add a row**.',
          'Press **Save the ticked events**.'
        ], notes: [
          'Do not add service events to the list: brothers type those in themselves.',
          '**Voting Chapter** is only for the voting sessions after rush events. A weekly chapter with a vote stays a Chapter.',
          'The calendar changed later? Press the button again. It shows what is new or moved.',
          'Nothing on the calendar yet? Use **Or fill in the weekly meetings by hand**.'
        ] },
      { title: 'Charge the dues of {next}', page: 'treasurer', by: 'Treasurer', done: 'dues', steps: [
          'Wait for the national invoice. Then check the amount at **Brother dues**. Wrong? Change it first: [Treasurer](#treasurer).',
          'Pick the day from the invoice under **Due date**.',
          'Press **Charge dues to all active**. Check the amount and the day in the question: a mistake has to be taken back one person at a time.'
        ], notes: [
          'PNM dues come later, once the pledges have an account. See [Treasurer](#treasurer).'
        ] },
      { title: 'Set up the pledge class', page: 'marshal', by: 'Marshal', done: 'pledges', steps: [
          'Open **Set up**, press **New class**, fill in the dates and links, and press **Create the class**.',
          'At the first meeting, open **Sign-up code** and have every pledge scan it.',
          'Press **Look again**, tick who is there, and press **Let them in**.'
        ], notes: [
          'Step by step: [Marshal](#marshal).'
        ] },
      { title: 'Save the backup of the old semester', page: 'standards-board', by: 'Standards Chair', done: 'backup', steps: [
          'Any day after the start, press **Download the backup of ...**, the button with the name of the old semester.',
          'Put the file in the folder "Portal backups", under Exec in the chapter\'s shared Google Drive. Not there yet? Make it: only exec can open what is under Exec.'
        ], notes: [
          'It says that the backup is not complete? Reload the page and download it again.'
        ] },
      { title: 'Clear the photos of the old semester', page: 'semester', by: 'An admin', done: 'photos', steps: [
          'Check that nothing from the old semester waits under **To review** on [Review service hours](service) and [Review PD hours](pd-hours).',
          'Under **Old photos**, find the old semester and press **Download zip**.',
          'Open the zip to see that the photos are in it. Put it in the folder "Portal backups", under Exec in the chapter\'s shared Google Drive.',
          'Press **Clear photos**.'
        ], notes: [
          'The zip is then the only copy. The excuses and hours themselves stay on the site.'
        ] }
    ] },

    { id: 'regent', title: 'Regent and Vice-Regent', who: ['regent', 'vice_regent'], tasks: [
      { title: 'Publish a newsletter issue', page: 'newsletters-admin', steps: [
          'Upload the PDF to the chapter shared drive. In Google Drive, share it with "Anyone with the link" as Viewer and copy the link.',
          'Under **Publish a newsletter**, fill in **Title**, **Issue date** and **Short description (optional)**.',
          'Choose the **Photo for the email**.',
          'Paste the link into the **Google Drive link** box and check everything once more.',
          'Press **Publish newsletter**. It is on the public Newsletters page at once.'
        ], notes: [
          'Only the photo can be changed afterwards. For any other mistake, press **Delete** and publish it again, before you email it.'
        ] },
      { title: 'Email a newsletter to the subscribers', page: 'newsletters-admin', steps: [
          'Under **Published newsletters**, find the issue and press **Send me a test**.',
          'Read the test in your own inbox. Look in spam if it is not there.',
          'Press **Email subscribers** and confirm.',
          'Read the line under the title. It says how many are still to go and when to press **Email subscribers** again. Go on until it says **Everyone has it.**'
        ], notes: [
          'At most 90 emails go out in 24 hours. Pressing again never sends the same issue to somebody twice.'
        ] },
      { title: 'Change the links on Home', page: 'portal-links', steps: [
          'Find the link under **Links on Home**. On a phone, tap **Edit** next to it.',
          'Change its name, or paste the new address into **Link**.',
          'For a new one, press **+ Add a link**, type its name and its **Link**, and choose under **Who sees it**. Without a name and an address nothing is saved. Only links that leave the portal go here: its own pages are on Home by themselves.',
          'Look at **Preview**, then press **Save changes**.'
        ], notes: [
          'Tick **Hide** to take a link off Home for a while without losing it.'
        ] },
      { title: 'Add an event to the chapter calendar', steps: [
          'Open Google Calendar, signed in as regent@thetatauzd.org or with your own account if the calendar is shared with it.',
          'Create the event with its time and place. Choose "Theta Tau Calendar" for it, not the account\'s own calendar.',
          'Write the title so the site knows it: "Chapter #5", "Info Night #1 (Rush)", "Initiation". Put (Rush) behind every rush event brothers must attend.',
          'Save it. It shows on Home by itself.',
          'Can brothers get demerits for missing it? Open [Semester setup](semester), press **Get events from the calendar**, check the list and press **Save the ticked events**.'
        ], notes: [
          'An event that is only on the calendar has no roll call and gives no demerits.',
          'The same goes for a change: when an event moves, get the events from the calendar again and save them.',
          'Semester setup reads only the running semester. Get the events of {next} once {next} is started there.'
        ] },
      { title: 'Change a number after a bylaws vote', page: 'settings', steps: [
          'Find the number. What an absence costs is under **Event types**, the rest is under **Bylaw numbers**.',
          'Change it and press the **Save** button of that group. What is typed in the other groups stays there, but each group is saved with its own button.',
          'Type why, with the section of the bylaws, and press OK. Cancel saves nothing.'
        ], notes: [
          'A change counts for the whole running semester, also for absences that are already recorded. Dues that are already charged stay as they are.',
          'If it is only for {next}, wait until {next} is started on [Semester setup](semester). Until then it changes {now}.',
          'New dues for {next}: change the amount once {next} is started on [Semester setup](semester), before the Treasurer charges them.'
        ] },
      { title: 'Let a chair open another page', page: 'settings', steps: [
          'Under **Positions**, find the position. On a phone, tap **Edit** next to it.',
          'Tick what it can do. Under the table it says what each word opens.',
          'Press **Save positions**, type why, and press OK.',
          'Open [User management](admin), tap **Refresh everyone\'s permissions** and press **Recompute permissions from positions**.',
          'Ask the chair to reload the portal.'
        ], notes: [
          'This is for everybody who holds the position, now and later.',
          '**standards** also shows every excuse reason and photo. **Member records** shows GPAs, phone numbers and birthdays.'
        ] },
      { title: 'Correct the chapter numbers on the public site', page: 'site-admin', steps: [
          'Go to **Chapter numbers** at the bottom and press **Update now**.',
          'Is **Active members** still wrong? Correct the statuses on [User management](admin), then come back and press **Update now** again.'
        ], notes: [
          'Nobody types these numbers. Hours come from [Review service hours](service), the GPA from what brothers send in their semester update.',
          'They are counted again once a day when somebody on exec opens Home.'
        ] }
    ] },

    { id: 'people', title: 'People joining, leaving and changing', who: ['regent', 'vice_regent', 'standards_chair'], tasks: [
      { title: 'Approve a sign-up', page: 'admin', steps: [
          'Under **Pending approval**, check the name and the **Roll #** against the Brother List, the spreadsheet of all brothers in the chapter\'s shared Google Drive. A wrong number? Correct it in the box on this page.',
          'Under **Approve as**, pick what they are. For a brother, pick when they pledged: it decides their hours and dues.',
          'Press **Approve**. The portal then opens for them.',
          'Were the dues of {now} charged already? Tell the Treasurer: **Charge people you pick** on [Treasurer](treasurer).'
        ], notes: [
          'Do you not know the person, or did they sign up twice? Press **Delete**.',
          'The name is wrong? Approve them first, then press **rename**.'
        ] },
      { title: 'Make an initiated pledge a brother', page: 'admin', steps: [
          'Find them under **Members**. On a phone, press **Edit** to open the row.',
          'Pledged this semester: set **Status** to **Active**, **pledged {now}**.',
          'Pledged last semester and initiated only now: set it to **Active**, **pledged {last} (initiated late)**.',
          'Read the question, it says what they owe, and confirm.',
          'Type their number under **Roll #**. It saves when you leave the box.'
        ], notes: [
          'Wrong semester? Correct it under **Pledged in**.',
          'Initiated late means a regular brother from today: all hours and brother dues. If the dues of {now} were charged already, tell the Treasurer.',
          'Then add them to the Family Tree. How: [Marshal](#marshal).'
        ] },
      { title: 'Put somebody on Co-op or Abroad', page: 'brother-updates', steps: [
          'Ask them to open [Semester update](update), pick **Co-op** or **Abroad**, fill in every box below it and press **Send**.',
          'Find them under **Status changes to apply** and press **Apply**. Only an admin can.',
          'Were they charged dues already? The Treasurer finds them under **Dues to fix** on [Treasurer](treasurer).'
        ], notes: [
          'They cannot send it, it already asks about {next}, or there is no **Apply** button? Set their **Status** by hand on [User management](admin).',
          'From then on they are not on the roll, cannot vote and cannot send hours or excuses. Earlier demerits stay.'
        ] },
      { title: 'Bring somebody back from Co-op or Abroad', page: 'brother-updates', steps: [
          'Back only for {next}? Do nothing now: the start brings them back if their update for {next} says Active.',
          'Back during {now}: ask them to open [Semester update](update), pick **Active** and press **Send**.',
          'Find them under **Status changes to apply** and press **Apply**. Only an admin can.',
          'If they owe dues for {now}, the Treasurer uses **Charge people you pick** on [Treasurer](treasurer).'
        ], notes: [
          'They cannot send it, it already asks about {next}, or there is no **Apply** button? Set their **Status** to **Active** by hand on [User management](admin).',
          'The site then asks for all hours of {now}. If they do not owe them, take their tick off in the Preview when {next} is started.'
        ] },
      { title: 'Decide an Early Alumnus request', page: 'brother-updates', steps: [
          'They ask for it in their [Semester update](update), with the box **Request Early Alumnus status**.',
          'Hold the chapter vote.',
          'Under **Early Alumnus requests**, enter the **Meeting date** and press **Approve** or **Deny**.',
          'After a yes they become Alumni at once. Are they still listed under **Status changes to apply**? An admin presses **Apply**.'
        ], notes: [
          'A yes charges the Early Alumnus fee and takes back unpaid dues. Dues they paid already are for the Treasurer to refund.',
          'If the request is for {next}, they become Alumni when {next} is started.',
          'Wrong decision? An admin opens **Change the decision**. After a yes that becomes a no, set their **Status** on [User management](admin) again and tell the Treasurer about the dues.'
        ] },
      { title: 'Hand over the positions after elections', page: 'admin', steps: [
          'Find the new officer under **Members**. On a phone, press **Edit** to open the row.',
          'Press **+ Add** or **Edit** under **Positions**, tick the position and press **Save**.',
          'When all new officers have theirs, take the positions of the old ones away the same way. Do your own last.',
          'Regent: hand over the sign-in of regent@thetatauzd.org. The new Regent then changes its password and recovery details.',
          'Signed in as regent@thetatauzd.org, share the chapter\'s Google calendar with the new exec and remove the ones who left.'
        ], notes: [
          'The new pages show up in their menu when they open or reload the portal.',
          'The Regent, Vice-Regent and Standards Chair are admins as long as they hold the position. Anybody else stays admin until another admin presses **Remove admin**.',
          'The officers named on the public pages do not change by this. See [Technology Chair](#tech).'
        ] },
      { title: 'Take somebody out who resigned or was removed', page: 'admin', steps: [
          'Settle their money on [Treasurer](treasurer) first. Somebody whose account is deleted is no longer listed there, so **Delete** refuses while they owe something this semester.',
          'Under **Positions**, press **Edit**, take off every tick and press **Save**. Open it once more: if **Remove admin** is there, press it.',
          'To let them keep a sign-in, set **Status** to **Alumni**. To end their access, press **Delete**, which cannot be undone.',
          'On the [Family tree](family-tree), tap them, press **Edit**, pick their **Standing (officers only)** and press **Save**.'
        ], notes: [
          'As **Alumni** they have no roll, dues, votes or emails, but can still open Stats, the chapter minutes, the Family Tree and the Resume bank.',
          '**Delete** removes the account, phone, emails, birthday, GPA, photo and resume. Payments and attendance stay on record.',
          'Do not press **Remove** on the Family Tree: it takes them out of the tree. The standing is only seen by officers and changes no access.',
          'A pledge who drops out: [Marshal](#marshal) first, then **Delete** here.'
        ] },
      { title: 'Correct a wrong name or roll number', page: 'admin', steps: [
          'Find them under **Members**. On a phone, press **Edit** to open the row.',
          'Press **rename**, or type the number under **Roll #**. The number saves when you leave the box.',
          'On the [Family tree](family-tree), tap them, press **Edit**, correct **Name** or **Roll #** and press **Save**.',
          'Correct the Brother List in Drive by hand if it is wrong there too.'
        ], notes: [
          'Is the class under their name wrong or missing? The roll number and last name have to be the same here and on the Family Tree.'
        ] }
    ] },

    { id: 'standards', title: 'Standards Chair', who: ['standards_chair'], tasks: [
      { title: 'Rule on excuse requests each week', page: 'standards-board', steps: [
          'Go to **Excuse requests** and stay on **To decide**. Read each reason and look at the photos.',
          'If a card says **Event not linked yet**, pick the real event under **Link to an event…**.',
          'Type a note if you want. They see it next to your answer.',
          'Press **Approve** or **Deny**. For several at once, tick them and use the bar at the bottom.'
        ], notes: [
          'Roll already taken? The absence changes by itself after your ruling.',
          'The event is not in the list to pick from? Add it on [Attendance](attendance) first, then reload this page. An absence without a linked event cannot be approved.',
          'Rule on everything before the new semester starts. After that this page shows only the new semester.'
        ] },
      { title: 'Change a ruling', page: 'standards-board', steps: [
          'Under **Excuse requests** press **Decided** and find the request.',
          'Correct the note if it no longer fits.',
          'Press **Change to approved** or **Change to denied**. The demerits follow by themselves.'
        ] },
      { title: 'Add or take off demerits', page: 'standards-board', steps: [
          'Under **Adjustments** pick the person in the **Brother** list.',
          'Type the **Change**: 4 adds four demerits, -4 takes four off.',
          'Set the **Date** and type a **Reason**. They read the reason on their Stats page.',
          'Press **Add adjustment**.'
        ], notes: [
          'Do not enter anything for a Lock In: it counts from the roll.'
        ] },
      { title: 'Undo an adjustment', page: 'standards-board', steps: [
          'Open **Recent adjustments** and find the wrong entry.',
          'Under **Adjustments** pick the same person and type the opposite number: -4 for a 4.',
          'Type a **Reason** such as: Correction of the entry of October 3.',
          'Press **Add adjustment**.'
        ], notes: [
          'An entry cannot be changed or deleted. Both stay on the person\'s record and add up to zero.'
        ] },
      { title: 'Set somebody\'s standing by hand', page: 'standards-board', steps: [
          'Tap the person under **Demerit dashboard**, then **Standing override…**.',
          'Type good, warning or bad and confirm.',
          'Type the reason and confirm.'
        ], notes: [
          'It replaces the standing worked out from the demerits, for this semester only. The demerits stay as they are.',
          'To take it away, press **Standing override…** again, empty the box and confirm.'
        ] },
      { title: 'Correct what somebody carried in from last semester', page: 'standards-board', steps: [
          'Find the person under **Roll-over from last term**.',
          'Type the right number and tap outside the box. It saves by itself.'
        ], notes: [
          'Needed when hours from last semester were approved after {now} had started.',
          'The person is not in that list? Then nothing was carried in. Add the demerits under **Adjustments**.',
          'Somebody who pledged last semester carries nothing in: set **Pledged in** on [User management](admin) instead.'
        ] },
      { title: 'Look up one person, or everyone in bad standing', page: 'standards-board', steps: [
          'Under **Demerit dashboard** type a name, or pick **Bad standing** or **Warning** in the list.',
          'Tap the person to see how the total adds up.',
          'Press **Member page** for every demerit with its date, attendance, excuses, dues and hours. Earlier semesters are in the list at the top.'
        ], notes: [
          'Co-op, Abroad and Alumni show only under **Everyone (incl. co-op and alumni)**. For a pledge, tap the name on [User management](admin).'
        ] },
      { title: 'Save the backup at the end of the semester', page: 'standards-board', steps: [
          'Rule on every open excuse request first.',
          'Once the new semester is started, press **Download the backup of ...**, the button with the name of the old one.',
          'Put it in the folder "Portal backups", under Exec in the chapter\'s shared Google Drive. Not there yet? Make it.'
        ], notes: [
          'The file holds every excuse reason, demerit and balance. Never put it in a folder brothers can open.',
          'The photos are not in it. They are saved on [Semester setup](semester).',
          'It says that the backup is not complete? Reload the page and download it again. If the same parts are still missing, ask an admin to download it.'
        ] }
    ] },

    { id: 'voting', title: 'Run a vote', who: ['regent', 'vice_regent', 'standards_chair'], tasks: [
      { title: 'Hold a yes or no vote', page: 'standards', steps: [
          'Pick **Regular Vote**, then **Yes / No**, then **Add polls by hand**.',
          'Make up an **Access code** and press **Open the session**.',
          'Tell the room the code. They type it on [Voting](voting) and press **Join session**.',
          'On [Session control](standards) type the question under **Poll name** and press **Add to queue**. Repeat for more questions.',
          'Press **Open poll**. **Waiting on ...** names who has not voted yet.',
          'Press **Close poll** when the room is done. The result shows under **Results**.'
        ], notes: [
          'With more polls waiting, closing one moves on to the next. **← Previous** brings back the last result.',
          'Closed too early? Go back to that poll and press **Reopen**.',
          'Somebody left? **Kick** or **Remove offline** takes them off the count. A vote they already sent still counts.',
          'You vote on your own phone, on [Voting](voting), like everybody else.'
        ] },
      { title: 'Vote on bids or pledges with a slide deck', page: 'standards', steps: [
          'On a laptop, open the deck in Google Slides and choose File, Download, Microsoft PowerPoint (.pptx).',
          'Pick **Regular Vote**, then **Yes / No**, then **Upload the slide deck**, and choose the file.',
          'If it asks **Which round is tonight?**, pick the round.',
          'Check the list. Type missing names, and remove slides that are not a candidate with the ✕.',
          'Pick **Self-paced quiz** (everyone at their own speed) or **Standards opens each one** (you open every candidate).',
          'Type a **Vote title** and an **Access code**, press **Open the session** and tell the room the code.',
          'Press **Open poll**, and **Close poll** when it says **Everyone connected has voted.**'
        ], notes: [
          'Self-paced: tell the room that nothing counts until they press **Submit All Votes** at the end on [Voting](voting). After that they cannot change it.',
          'With **Standards opens each one**, closing a candidate moves on to the next. Press **Open poll** again each time.'
        ] },
      { title: 'Rank candidates in a rush prelim', page: 'standards', steps: [
          'On a laptop, open the deck in Google Slides and choose File, Download, Microsoft PowerPoint (.pptx).',
          'Pick **Ranked Scorecard**, then **Upload the slide deck**, and choose the file. Check the names.',
          'Keep **Self-paced quiz**. Type a **Vote title** and an **Access code**, press **Open the session** and tell the room the code.',
          'Press **Open poll**. Everyone rates each candidate from -2 to +2.',
          'Press **Close poll** when it says **Everyone connected has voted.**',
          'Type the lowest total that passes under **Cutoff (minimum score)** and press **Save**. The list shows who made it.'
        ], notes: [
          'Tell the room that nothing counts until they press **Submit All Ratings** at the end on [Voting](voting). After that they cannot change it.',
          'Another round with those who passed: **Build next round**, then **Create round**, then **Next poll →** and **Open poll**.'
        ] },
      { title: 'Elect officers', page: 'standards', steps: [
          'Pick **Election**.',
          'Type one line for each position: the position, a colon, then the names with commas between them.',
          'Type a **Vote title** and an **Access code**, press **Open the session** and tell the room the code.',
          'Press **Open poll** for the first position, and **Close poll** when everyone has voted.',
          'Read who has a majority. If nobody has, hold a runoff first (next task).',
          'Press **Next poll →**, then **Open poll** for the next position.'
        ], notes: [
          'Forgot a position? Type it under **Add polls** in the same way and press **Add to queue**.',
          'The vote changes nobody\'s position. Do that on [User management](admin) when the new officers take over.'
        ] },
      { title: 'Hold a runoff or a revote', page: 'standards', steps: [
          'Press **Close poll**. Under **Runoff or revote** the top two names are filled in.',
          'Change the names if the chapter wants others on the ballot.',
          'Press **Add it next in the queue** and confirm.',
          'Press **Next poll →**, then **Open poll**.'
        ], notes: [
          'Already on the next position? **← Previous** brings the closed one back.'
        ] },
      { title: 'Show the vote on the projector', page: 'regent', steps: [
          'On the laptop at the projector, sign in to the portal and open **Regent display** from the Officer tools menu.',
          'Type the code of the vote and press **Connect**.'
        ], notes: [
          'It shows how many voted and who is missing, never a result.',
          'Keep [Session control](standards) off the projector: it shows the result as soon as a poll closes.',
          'Is the vote run from the same laptop? **Regent board ↗** on [Session control](standards) opens it without the code.',
          'It opens only for the Regent, the Vice-Regent, the Standards Chair and other admins.'
        ] },
      { title: 'Somebody cannot get in or cannot vote', page: 'standards', steps: [
          'Compare what they typed with the **Code** at the top of Session control. Capitals do not matter.',
          'Have them reload [Voting](voting). Whoever had joined comes back by themselves.',
          'If it says they were removed, they press **Back to code entry** and type the code again.',
          'If their vote is refused, look at their **Status** on [User management](admin). Only Active brothers can vote.'
        ], notes: [
          'A new account cannot open Voting until it is approved under **Pending approval** on [User management](admin).',
          'You closed Session control during a vote? Press **Go back to it** on Home or on [Session control](standards), on the computer that started the vote.',
          'On another computer: pick **Ranked Scorecard**, then **Add polls by hand**, type the same code and press **Open the session**. A mistyped code starts a new, empty vote.'
        ] },
      { title: 'End the vote', page: 'standards', steps: [
          'Press **Close poll** if one is still open.',
          'Press **End session** and confirm. [Session history](history) opens by itself, with this vote in it.'
        ], notes: [
          'An ended session cannot be opened again. To vote once more, start a new one.',
          'The slide deck and its photos are deleted too. To vote on it again, upload the file again.'
        ] },
      { title: 'See the result of a vote, or show it to the chapter', page: 'history', steps: [
          'Tap the vote to see every result.',
          'Press **Show chapter** for a page to put on the projector, or **Export Excel** for a file.',
          'Press **Edit** to give it a name you will find again, then **Save**.'
        ], notes: [
          'With a slide deck, a yes or no vote is green here from 75% yes. In a round before the last one, green means the person went on. If yours needs another share, read the percent.',
          '**Show chapter** lists who passed and who did not, from 75% yes too. A deck everybody went through at their own speed is a table with the percents there.',
          '**Delete** removes a vote for good.'
        ] }
    ] },

    { id: 'scribe', title: 'Scribe', who: ['scribe'], tasks: [
      { title: 'Take roll at chapter', page: 'attendance', steps: [
          'Tap tonight\'s event under **Events**.',
          'Tap **Everyone present**.',
          'Tap **Absent** next to everyone who is missing.',
          'Press **Save attendance**, check the names of the absent and press OK.'
        ], notes: [
          '**Quorum ...** above the names is green when enough Active brothers are there. It is right once the absent are marked.',
          'Only one person takes roll for an event. If two people save it, the last one counts.',
          'Save every roll before {next} is started. After that it cannot be saved any more.',
          'Somebody is there but not in the list? Open **Somebody missing from this list?** below the names, pick them and press **Add to the roll**, then **Save attendance**.',
          'Not in there either? An admin has to approve their account first. Then reload the page.'
        ] },
      { title: 'Know what E, L and ? next to a name mean', page: 'attendance', steps: [
          '**E**: Standards approved an excuse. Mark them **Absent** if they are not there. The excuse is counted by itself.',
          '**L**: they may arrive late or leave early. Mark them **Present** if they were there.',
          '**?**: Standards has not decided yet. Mark what you see.'
        ], notes: [
          'When Standards decides later, the demerits follow by themselves. You do not have to change the roll.',
          'No letter: there is no request for this event, or it was denied.'
        ] },
      { title: 'Fix a roll that was saved', page: 'attendance', steps: [
          'Tap the event under **Events**.',
          'Tap **Present** or **Absent** next to the name.',
          'Press **Save attendance** and OK. The demerits follow by themselves.'
        ], notes: [
          'The list shows who was on the roll that night. Someone who became Active later is not on it. Were they there? Add them under **Somebody missing from this list?** and save.',
          'Added the wrong person and saved already? Leave them **Present**: that changes no demerits, except at a Lock In. **Absent** counts against anybody on the roll, also somebody on co-op.'
        ] },
      { title: 'Add an event that is missing, or a Lock In', page: 'attendance', steps: [
          'Open **Add an event** below the list of events.',
          'Type the title and set the date and the start time.',
          'Pick the **Type**. For a lock-in that is **Lock In**.',
          'Press **Add event**.',
          'Tap the new event in the list to take roll.'
        ], notes: [
          'Set the real start time: it decides whether an excuse was sent on time.',
          'A weekly chapter with a vote in it is a Chapter Meeting, not a Voting Chapter.',
          'Lock In: everyone marked **Present** gets demerits taken off by itself. Do not enter it on [Demerits](standards-board) too, or it counts twice.'
        ] },
      { title: 'Change or remove an event', page: 'attendance', steps: [
          'Tap the event under **Events**.',
          'Open **Edit or remove this event** below the names.',
          'Change what is wrong and press **Save changes**, or press **Remove event** and OK.'
        ], notes: [
          'Removing an event also deletes its roll and the demerits from it. There is no undo.',
          'Another type changes the demerits of everyone on the roll.'
        ] },
      { title: 'Write the minutes from the chapter slides', page: 'minutes-edit', steps: [
          'Save the roll on [Attendance](attendance) first. The number present comes from it.',
          'On [Write minutes](minutes-edit), press **Write up ...** (the button names the chapter).',
          'Paste the link to the slides under **Address of the slides** and press **Fill in from the slides**.',
          'Look at **Also in the slides** and **Only a picture** below the button. Press **Add to ...** or type in what belongs in the minutes.',
          'Go through **Coming up**, **Forms and links**, **Votes** and **Reports**. Cut what nobody needs.',
          'Give every form a due date. Pick what came of each vote: they start as **Discussed, no vote**.',
          'Press **Look it over and publish** and read the email.',
          'Press **Send me a test** and look at it in your inbox.',
          'Leave **Email it to ... brothers** ticked and press **Publish** **and email it**. It goes out at once, without another question.'
        ], notes: [
          'Another kind of meeting, such as a voting chapter: press **New minutes** and pick it under **Chapter from the events list**.',
          'Closed chapter is left out by itself, up to a slide such as EXEC REPORTS or NEW BUSINESS. **Left out** says which slides. Still read everything: it can miss something.',
          'Brother of the Week: type the full name, as it is in the portal, on a line of its own and the reason on the next line. Home shows both.',
          'You can stop and go on later. The draft saves itself, and brothers do not see it.'
        ] },
      { title: 'Correct published minutes, or email them again', page: 'minutes-edit', steps: [
          'Press **Open** next to the minutes under **This semester**.',
          'Change what is wrong.',
          'Say what you changed under **What changed (brothers see this)**.',
          'Press **Look over the changes and publish**.',
          'Tick **Email this version too, to ... brothers** if everyone should get it again.',
          'Press **Publish the changes**.'
        ], notes: [
          'The email did not reach everyone? Open the minutes and press **Email brothers**. Nobody gets the same version twice.',
          'Published minutes cannot be deleted. Take the wrong part out and publish again.',
          'Publish the last minutes before {next} is started. After that they cannot be opened here any more.'
        ] },
      { title: 'Go on after the phone reloaded or lost signal', page: 'attendance', steps: [
          'Roll: tap the same event on the same phone and press OK when it asks to restore the roll.',
          'Press **Save attendance**.',
          'Minutes: on the same phone, go to [Write minutes](minutes-edit) and press **Open** next to the ones marked **Not saved yet**. They save by themselves.'
        ], notes: [
          'Is the page still open? Do not close it. With signal again, press **Save attendance** once more. Minutes save at your next change.'
        ] }
    ] },

    { id: 'treasurer', title: 'Treasurer', who: ['treasurer'], tasks: [
      { title: 'Charge dues when the national invoice arrives', page: 'treasurer', steps: [
          'Under **Dues**, check **Brother dues** and **PNM dues**. Wrong? Change them in [Chapter settings](settings) under **Dues and late fees**, press **Save ...** below them and open [Treasurer](treasurer) again.',
          'Set **Due date** to the day from the invoice.',
          'Press **Charge dues to all active**. Check the number of people, the amount and the day in the question, then press OK. A mistake has to be taken back one person at a time.',
          'If the pledges pay by another day, change **Due date**.',
          'Press **Charge PNM dues**. Check the number of pledges, the amount and the day, then press OK.'
        ], notes: [
          'The page says that everyone is already charged? Then you or another officer did it before: check the day and the amount under **Balances**. Nobody is charged twice.',
          'Early Alumni and brothers who pledged in {now} are not charged brother dues. That is right.',
          'Fewer pledges than you expected? Somebody is not approved yet. Press **Charge PNM dues** again once they are.',
          'Use **Charge people you pick** for somebody made Active later, a new brother without PNM dues, or a pledge from last semester who was never charged them.',
          'Charged last semester but not paid? It is already under **Balances**, as last semester\'s balance. Do not charge it again. It has no due date and never counts as late: look under **Owing**.'
        ] },
      { title: 'Charge a trip, or dues to a few people', page: 'treasurer', steps: [
          'Under **Charge people you pick**, choose **What for**: **Trip**, **Brother dues** or **PNM dues**.',
          'For a trip, type its name and the **Amount**. For dues the amount is filled in.',
          'Set **Due**. For a trip it starts as today, so change it.',
          'Tick the people under **Who**.',
          'Press **Charge selected**, read the question and press OK.'
        ], notes: [
          'A trip without late fees: untick **Late fees apply**.',
          'Somebody back from Co-op or Abroad is listed for dues only after an admin has made them Active.'
        ] },
      { title: 'Record a payment', page: 'treasurer', steps: [
          'Under **Balances**, find the person and tap the name.',
          'At the charge they paid, type the amount. Leave it empty if they paid everything they owe on it.',
          'Under **Paid on**, pick the day they paid. It starts as today.',
          'Pick how they paid and press **Record payment**. It saves at once.'
        ], notes: [
          'Late fees count up to the day under **Paid on**, not up to the day you record it.',
          'Paid on time, but recorded late? Pick the day they paid, and there is no late fee. The empty box then shows what they owed on that day.',
          'Did the money come before {now} started? The page names the first day you can pick.',
          'The site adds late fees by itself. Never charge one yourself.',
          'Only people with a charge in {now} are listed, and people in bad standing, for their buy-out.'
        ] },
      { title: 'Fix a wrong payment, or somebody paid too much', page: 'treasurer', steps: [
          'Under **Balances**, tap the person.',
          'Press **reverse** next to the wrong payment and type a reason.',
          'On the charge it belongs to, type the right amount, pick the day they paid under **Paid on** and press **Record payment**. Never more than they owed on that charge.',
          'Paid too much? Give the rest back, or record it on another charge they owe.'
        ], notes: [
          'The chip **Overpaid** marks everybody who paid too much.',
          '**Paid on** starts as today. Leave it like that for an old payment and a late fee is added that they do not owe.',
          'A late fee was waived first, and then you recorded that they paid on time? The page says **Overpaid**. Press **reverse** next to the waiver.',
          'A wrong waiver or payment plan is taken back with **reverse** too.'
        ] },
      { title: 'Take back a charge (mistake, Co-op, Abroad, Alumnus)', page: 'treasurer', steps: [
          'Under **Balances**, find the person. **Dues to fix** lists everybody charged dues who is now on Co-op, Abroad or an Alumnus.',
          'Tap the name. If something was paid on the charge, press **reverse** next to each payment and type a reason.',
          'Press **reverse charge** and type a reason.',
          'Give back what they paid, or record it on another charge they owe.'
        ], notes: [
          'Somebody who was a brother all semester and became an Alumnus at the end of it still owes the dues. Leave them.',
          'To charge the dues again, use **Charge people you pick**. **Charge dues to all active** skips them.',
          'A balance from an earlier semester has no **reverse charge**. If it is wrong, press **Waive**, type the reason and press **Save waiver**.'
        ] },
      { title: 'Give somebody more time to pay, or waive a charge', page: 'treasurer', steps: [
          'Under **Balances**, tap the person and find the charge.',
          'For more time, press **Payment plan**, pick the **Last day to pay** and press **Save payment plan**.',
          'Record each part they pay with **Record payment**.',
          'To let them off instead, press **Waive**. Type the **Amount to waive**, or leave it empty to waive all that is owed on that charge, late fee included.',
          'Type the **Reason** and press **Save waiver**.'
        ], notes: [
          'Only the late fee? The form says how much of what they owe is late fee. Type that amount.',
          'After a waiver the charge gets no more late fees and no demerits for paying late, also when part of it is still unpaid.',
          'Late fees stop on the day you make the plan. Fees from before that day stay.',
          'If the last day passes unpaid, late fees count again from the first due date.',
          'Choose the last day well: a second plan brings back the late fees up to the day you make it.'
        ] },
      { title: 'Record a buy-out of demerits', page: 'treasurer', steps: [
          'Under **Balances**, tap the person. The box **Bad standing · buy-out ...** says what it costs.',
          'Collect the money.',
          'Press **Record buy-out paid**, read the question and press OK. Their demerits are now 0.'
        ], notes: [
          'The box is there only for somebody in bad standing. They are listed under **Balances** without a charge too.',
          'To undo it, press **reverse** next to the buy-out payment. Then press **Waive** on the buy-out, leave the amount empty, type the reason and press **Save waiver**. Then ask the Standards Chair to add the demerits again on [Demerits](standards-board).'
        ] },
      { title: 'Settle the money before the next semester starts', page: 'treasurer', steps: [
          'Record every payment you have received.',
          'Under **Balances**, choose **Dues to fix** and take back the dues of everybody listed, except brothers who graduate now.',
          'Choose **Everyone listed** and fix everybody with the chip **Overpaid**. Money paid too much does not move to {next}.',
          'Press **Export to Excel** and put the file in the folder "Portal backups", under Exec in the chapter\'s shared Google Drive.',
          'Tell the admin who starts {next} that the money is settled.'
        ], notes: [
          'After the start this page shows only the new semester.',
          'What people still owe moves along as one charge each, if **Carry unpaid balances into the new semester** is ticked on [Semester setup](semester).',
          'The Excel file shows what everybody owes. Never put it in a folder brothers can open.'
        ] }
    ] },

    { id: 'corresponding', title: 'Corresponding Secretary', who: ['corresponding_secretary'], tasks: [
      { title: 'See who has not sent the semester update', page: 'brother-updates', steps: [
          'Tap **Not sent yet**. It lists everyone who still owes one, pledges too. **Sent** lists who has done it, the newest first.',
          'Ask each of them to open the portal. For a brother the form comes up by itself. A pledge presses **Semester update** on Home.',
          'Press **Refresh** later to see what came in and who is left.'
        ], notes: [
          'The form comes up only while the update is open. It is opened on [Semester setup](semester), under **Brother updates**.',
          'Have them all before the new semester is started: the answers decide who is Active, Co-op, Abroad or Alumni.',
          '[Email the chapter](email) only writes to whole groups, so message these people yourself.',
          'Sent, but wrong? They open **Semester update** in their own menu, change it and send it again. Or you do it: under **Sent** press **See or change it** next to the name. It is marked as entered by you.'
        ] },
      { title: 'Fill in the update for somebody', page: 'brother-updates', steps: [
          'Ask them for their status. For Co-op or Abroad also ask where, the company or school, both dates and the distance.',
          'Tap **Not sent yet**, then **Fill in for them** next to the name.',
          'On the [Semester update](update), pick the status (pledges have none) and fill in what they told you.',
          'Press **Send**.',
          'The semester is already running and their status is a new one? Ask an admin to press **Apply** under **Status changes to apply**.'
        ] },
      { title: 'Decide an Early Alumnus request after the vote', page: 'brother-updates', steps: [
          'Find the name under **Early Alumnus requests**.',
          'Set the **Meeting date** to the day of the vote.',
          'Press **Approve** or **Deny**, read the question and press OK.',
          'If a line about dues shows under the name, tell the Treasurer what it says.',
          'Approved, and the semester is already running? Ask an admin to press **Apply** under **Status changes to apply**.'
        ], notes: [
          'Only an admin can change a decision. Admins are the Regent, the Vice-Regent, the Standards Chair and whoever was made admin by hand, such as the Technology Chair.',
          'The name is not there? They have to ask for it in their semester update first.'
        ] },
      { title: 'Send the changes to the Brother List', page: 'brother-updates', steps: [
          'Tap **Brother List** and wait until the changes are listed. Page open for a while? Press **Refresh** first, so the newest updates are in.',
          'Untick what should not go there.',
          'Press **Update Brother List (... selected)** and OK.',
          'Read the result next to each change. If one was **not written**, press **Check the Brother List again** and look at it once more.'
        ], notes: [
          'Do not sort the Brother List or add rows to it while this runs.',
          '**Another name on the list**: the roll number may be wrong. Check it before you tick anything.',
          '**Not matched**: nothing is sent for these people, and the line says why. An admin corrects a roll number on [User management](admin).'
        ] },
      { title: 'Email the chapter', page: 'email', steps: [
          'Pick a group under **Who gets it**.',
          'Type the subject and the message.',
          'Press **Look it over** and read it.',
          'Press **Send me a test** and look at it in your inbox.',
          'Press **Send to ... people** and OK. Keep the page open until it says that it was sent.'
        ], notes: [
          'Answers go to regent@thetatauzd.org, not to you.',
          'Alumni are in no group.',
          'What you typed stays on this phone or computer until it is sent.'
        ] },
      { title: 'Finish an email that did not reach everybody', page: 'email', steps: [
          'Look under **Sent**. The first line says how many emails can still go out today.',
          'None left? Come back the next day.',
          'Press **Send to the other ...** next to the email and OK.'
        ], notes: [
          'Nobody gets it twice. Do not write the email again: that would go to everyone.',
          'Chapter minutes count toward the same daily limit. To finish those, open them on [Write minutes](minutes-edit) and press **Email brothers**.'
        ] },
      { title: 'Export the updates to Excel', page: 'brother-updates', steps: [
          'Press **Export to Excel**. The file goes to your downloads.',
          'Keep it on your own device or under Exec in the chapter\'s shared Google Drive, which only exec can open.'
        ], notes: [
          'It holds GPA, phone numbers, emails and birthdays. Never send it to anyone outside exec.'
        ] }
    ] },

    { id: 'marshal', title: 'Marshal', who: ['marshal', 'pledge_aunt', 'pledge_uncle'], tasks: [
      { title: 'Set up the pledge class', page: 'marshal', steps: [
          'On the [Pledge dashboard](marshal), open **Set up** and press **New class**.',
          'Fill in **Name**, **Meeting time**, **Meeting place** and **What to wear and bring**.',
          'Under **Dates**, give each row its day. **Due ($)** is what a pledge pays that day. For a retreat, a test, or a meeting somewhere else, fill in **Time and place, if another**.',
          'Under **Text for the pledges**, write the **Semester overview** (the main tasks, one on each line) and describe the **PD project**.',
          'Under **Links for the pledges**, paste the address of the handout and the contact sheet. Add others with **Add a link**.',
          'Press **Create the class**.'
        ], notes: [
          'The pledges see all of this on their Home.',
          'You can change it at any time: change it and press **Save the class**. Only a date with a saved roll cannot be removed.',
          'The first row is the first meeting. The weekly forms start in its week.',
          'A link only opens for people the file is shared with. Share the contact sheet with the pledges, not with everybody who has the link.',
          'Tell the Treasurer the total and the last day to pay. Both are shown under the dates.'
        ] },
      { title: 'Let the pledges in at the first meeting', page: 'marshal', steps: [
          'Open **Set up**, then **Sign-up code**, and show it. They scan it or open thetatauzd.org/portal/join.',
          'They sign in with Google, check their name and press Sign up.',
          'Press **Look again** until everybody is on the list.',
          'Tick who is there, or press **Tick all**. Then press **Let them in**.'
        ], notes: [
          '**Tick all** leaves out whoever was de-pledged. To take somebody back, tick them yourself.',
          'Anybody with the link can sign up, so tick only people you know.',
          'Whoever you let in on the day of the first meeting is marked present for it.',
          'Somebody is missing because they asked for something else? An admin approves them as Pledge on [User management](admin). Then they are on this list.'
        ] },
      { title: 'Look after the weekly form', page: 'marshal', steps: [
          'A new week opens by itself every Monday and stays open. You do not have to press anything.',
          'Open **Weekly form** and pick the week. It shows who has not sent it and what they wrote.',
          'Under **Events of this week**, press **Get events from the calendar**, take the tick off what is not for pledges, and press **Save the ticked ones**. Or type an event with its day and press **Add**.',
          'You want no more answers for a week? Press **Close**. **Open again** takes it back.'
        ], notes: [
          'A pledge can change an answer as long as the week is open.',
          'A pledge ticks the brothers they had a coffee chat with. Each brother counts once in the semester.'
        ] },
      { title: 'Take attendance at a pledge meeting', page: 'marshal', steps: [
          'Open **Meetings**. Today\'s meeting is picked already.',
          'Tap **Present** or **Late** for everybody who is there, and **Excused** for whoever told you in time. Everybody starts as **Unexcused**.',
          'Press **Save attendance**.'
        ], notes: [
          'To correct a meeting, pick it again, change the marks and save.',
          'Late counts as there. **Class** shows how often somebody was late or excused, and so does their own Home.',
          'Two people can share the roll on two phones. Each of them presses **Save attendance**.'
        ] },
      { title: 'See how the class is doing and who is ready', page: 'marshal', steps: [
          'Open **Class**. Each row has the coffee chats, events, hours, meetings and what is paid.',
          'Press **Open** next to a name to read their weekly forms.',
          'Tick **National exam passed** or **Chapter exam passed** there. It saves at once.',
          '**Ready** means hours, internal hours, weeks and exams are done. **Not yet** means something is missing.'
        ], notes: [
          'Hours count once they are approved on [Review service hours](service).',
          'Coffee chats and missed meetings do not change **Ready**. Look at them yourself.'
        ] },
      { title: 'Take a pledge who drops out off the list', page: 'marshal', steps: [
          'Under **Class**, press **Open** next to the name, then **De-pledge**, and press OK.',
          'Tell the Treasurer, so that their charges are settled while the account is still there.',
          'Ask an admin to press **Delete** next to the name on [User management](admin). This cannot be undone.'
        ], notes: [
          'Until the account is deleted they can sign in as a pledge and are charged PNM dues with the others.',
          'Pressed **De-pledge** by mistake? Under **Set up**, tick the name and press **Let them in**.'
        ] },
      { title: 'Make the pledges brothers on the night of initiation', page: 'marshal', steps: [
          'Under **Class**, press **Open** next to each person who was initiated, then **Initiated**, then OK.',
          'The same night, ask an admin to open [User management](admin) and change each **Status** from Pledge to **Active**, pledged {now}.',
          'The admin also types the new number under **Roll #**.',
          'Add them to the [Family tree](family-tree). Pledge Aunt or Pledge Uncle: ask the Marshal to do it.'
        ], notes: [
          'Until an admin has changed the status they are not on roll call and cannot vote.',
          'Pressed **Initiated** by mistake? Press **Undo initiated** in the same place.',
          'Somebody who pledged last semester and is initiated only now: on [User management](admin) the admin takes the choice marked **(initiated late)**. Tell the Treasurer, because they owe brother dues now.'
        ] },
      { title: 'Add the new class to the Family Tree', page: 'family-tree', steps: [
          'Type the name of the big in the search box at the top and tap it.',
          'Press **+ Add a little**.',
          'Type **Name**, **Roll #** and **Major**.',
          'Set **Pledge class** every time, because the page only guesses it. For the first person: **+ New class**, then OK on its name. After that, pick the class from the list.',
          'Add a picture with **Choose photo** if you have one, and press **Save**.',
          'When everybody is in, press **Export**, then **Download a backup file**. Put it in the folder "Portal backups", under Exec in the chapter\'s shared Google Drive.'
        ], notes: [
          'Only exec can add people here. Pledge Aunt or Pledge Uncle: ask the Marshal to do it.',
          'Last name and **Roll #** must be the same as on User management. The other pages find the pledge class with them.',
          'Somebody with two bigs: put the second one under **Co-big**.',
          'The backup file has private notes in it. Never put it in a folder brothers can open.'
        ] }
    ] },

    { id: 'service', title: 'Community Service Chair', who: ['community_service_chair'], tasks: [
      { title: 'Approve or deny service hours', page: 'service', steps: [
          'Under **To review**, look at the event, the date, and the photo or who vouched for it.',
          'Check the **Hours** box. Change the number if they should get more or fewer.',
          'Check **Internal** (helps the fraternity) or **External** (helps the community). Pick one if none is picked, or tap the other one if it is wrong.',
          'Press **Approve**.',
          'To turn it down, press **Deny**, type why, and press **Deny now**. They will read what you type.'
        ], notes: [
          'Approved or denied by mistake? Open **Already decided**, find the entry and press **Review again**. It goes back under **To review**, where you decide again.',
          'Hours approved for last semester by mistake are not in that list. Open the person\'s record, pick last semester at the top, set the hours to 0 and press **Save**. Then ask the Standards Chair to correct the demerits that person started {now} with.',
          'A card marked with last semester is a late one. If you approve it, ask the Standards Chair to correct the demerits that person started {now} with.'
        ] },
      { title: 'Credit everybody who came to an event', page: 'service', steps: [
          'Under **Credit hours in bulk**, fill in **Event name**, **Hours each** and **Date**.',
          'Choose internal or external under **Internal or external?**',
          'Tick everybody who came.',
          'Press **Credit selected** and confirm. The hours are approved at once.'
        ], notes: [
          'Did somebody also send this event themselves? Deny that entry, or they get the hours twice.',
          'Wrong hours, or the wrong kind? Credit the same people again with the same event name and date. The new credit replaces the old one.',
          'Ticked somebody who was not there? Open **Already decided**, find them, press **Review again**, and deny the entry under **To review**.'
        ] },
      { title: 'Correct hours that are already approved', page: 'service', steps: [
          'Under **Progress**, find the person and tap their name. Their record opens.',
          'On the record, go to **Service hours** and find the entry.',
          'Change the hours, or **Internal** and **External**, and press **Save**.'
        ], notes: [
          'Type 0 to take the hours away. An entry cannot be deleted.',
          'For a pledge, choose **PNMs** in the list next to **Progress** first.'
        ] },
      { title: 'See who is short on hours', page: 'service', steps: [
          'Under **Progress**, choose **Still short** in the list. Whoever has the fewest hours comes first.',
          'Look at the number next to each name: that is what they still need.',
          'Choose **PNMs** in the list to see the pledges.'
        ] },
      { title: 'Show the leaderboard in chapter', page: 'service-board', steps: [
          'Sign in to the portal on the laptop at the projector and open this page.',
          'Press **Show on the big screen**.',
          'Press **Close** when you are done.'
        ], notes: [
          'The leaderboard counts itself when you approve hours.',
          'For the most hours in one week, look at **This week** on [Review service hours](service).'
        ] },
      { title: 'Finish the hours at the end of the semester', page: 'service', steps: [
          'Tell the chapter the last day to send hours. Once {next} is started on the site, nobody can send hours from {now}.',
          'Approve or deny everything under **To review** before {next} is started.',
          'Under **Progress**, choose **Still short** to see who will start {next} with demerits.'
        ], notes: [
          'Somebody marked "New brother" in the list starts {next} without demerits for missing hours.'
        ] }
    ] },

    { id: 'pd', title: 'Professional Development Chair', who: ['professional_development_chair'], tasks: [
      { title: 'Approve or deny PD hours', page: 'pd-hours', steps: [
          'Under **To review**, look at the photo or who vouched for it.',
          'Read the line **Already approved**, if there is one, so the same thing is not counted twice.',
          'Check the **Hours** box. Change the number if they should get more or fewer.',
          'Press **Approve**.',
          'To turn it down, press **Deny**, type why, and press **Deny now**. They will read what you type.'
        ], notes: [
          'Approved or denied by mistake? Open **Already decided**, find the entry and press **Review again**. It goes back under **To review**, where you decide again.',
          'Hours approved for last semester by mistake are not in that list. Open the person\'s record, pick last semester at the top, set the hours to 0 and press **Save**. Then ask the Standards Chair to correct the demerits that person started {now} with.',
          'A card marked with last semester is a late one. If you approve it, ask the Standards Chair to correct the demerits that person started {now} with.'
        ] },
      { title: 'Credit everybody who came to an event', page: 'pd-hours', steps: [
          'Under **Credit an event**, choose the **Kind**. It fills in the hours.',
          'Fill in **Event name** and **Date**, and check **Hours each**.',
          'Tick everybody who came.',
          'Press **Credit selected** and confirm. The hours are approved at once.'
        ], notes: [
          'Pledges are not in the list, because they owe no PD hours. A new brother is not in it either in the semester they pledged.',
          'Did somebody also send this event themselves? Deny that entry, or they get the hours twice.',
          'Wrong kind or wrong hours? Credit the same people again with the same event name and date. Press OK if it asks to replace the first credit.',
          'Ticked somebody who was not there? Open **Already decided**, find them, press **Review again**, and deny the entry under **To review**.'
        ] },
      { title: 'Correct hours that are already approved', page: 'pd-hours', steps: [
          'Under **Progress**, find the person and tap their name. Their record opens.',
          'On the record, go to **PD hours** and find the entry.',
          'Change the hours and press **Save**.'
        ], notes: [
          'Type 0 to take the hours away. An entry cannot be deleted.'
        ] },
      { title: 'See who is short on PD hours', page: 'pd-hours', steps: [
          'Under **Progress**, choose **Still short** in the list. Whoever has the fewest hours comes first.',
          'Look at the number next to each name: that is what they still need.'
        ] },
      { title: 'Change what counts as PD hours', page: 'settings', steps: [
          'Ask somebody on exec or the Technology Chair to do this with you. Chapter settings does not open for the Professional Development Chair.',
          'Under **What counts as PD hours**, change the **Hours** of a line, or untick **Offered** to take it off the list.',
          'For something new, type its name, press **Add**, and set its hours.',
          'Press **Save list**, type why, and press OK.'
        ], notes: [
          'Entries that were already sent keep their hours.'
        ] },
      { title: 'Show the PD leaderboard in chapter', page: 'pd-board', steps: [
          'Sign in to the portal on the laptop at the projector and open this page.',
          'Press **Show on the big screen**. The QR code on it opens the page to log PD hours.',
          'Press **Close** when you are done.'
        ], notes: [
          'The leaderboard counts itself when you approve hours.'
        ] },
      { title: 'Finish the hours at the end of the semester', page: 'pd-hours', steps: [
          'Tell the chapter the last day to send PD hours. Once {next} is started on the site, nobody can send hours from {now}.',
          'Approve or deny everything under **To review** before {next} is started.',
          'Under **Progress**, choose **Still short** to see who will start {next} with demerits.'
        ] }
    ] },

    { id: 'rush', title: 'Recruitment Chairs and rush', who: ['recruitment_chair', 'regent', 'vice_regent'], tasks: [
      { title: 'Get everything ready for the rush page', steps: [
          'Make the new Rush GroupMe and copy its invite link.',
          'Write down for each event: name, date, place, time, dress code, and whether it is invite only.',
          'Get the poster and one picture for each event.',
          'Send all of it to an admin: the Regent, the Vice-Regent, the Standards Chair or the Technology Chair. Only they can change the public rush page.'
        ] },
      { title: 'Put the poster and events on the rush page', page: 'site-admin', steps: [
          'Under **Poster**, press **Choose poster picture** and fill in **Description for screen readers**.',
          'Under **Event cards**, press **Remove** on every card from the last rush.',
          'Press **Add an event**. Fill in **Title** and **Date, place, time, dress code**.',
          'Tick **Invite only** if it is, and press **Choose picture**.',
          'Put the cards in order with **Move up** and **Move down**.',
          'Press **Save changes**.'
        ], notes: [
          'Only an admin can open this page: the Regent, the Vice-Regent, the Standards Chair or the Technology Chair.',
          'Visitors see the poster and the cards only while rush is open, so you can do this early.',
          'The cards have nothing to do with roll call. Rush events that brothers must attend are scheduled on [Semester setup](semester).'
        ] },
      { title: 'Open rush on the public site', page: 'site-admin', steps: [
          'Check that the poster and the event cards are the new ones.',
          'At the top, choose **Rush is open**.',
          'Check the semester in **Title while open**.',
          'Paste the new invite into **GroupMe invite link**.',
          'Press **Save changes**, then **Open the rush page** to see what visitors see.'
        ], notes: [
          'Only an admin can open this page: the Regent, the Vice-Regent, the Standards Chair or the Technology Chair.'
        ] },
      { title: 'Run the timer at speed dating', page: 'timer', steps: [
          'Fill in **Event Title**, **Duration (min)** and **Switch time (sec)**, the time to change tables. Set **Duration (sec)** to 0, or it is added to the minutes.',
          'Check that **Repeat after each cycle** is ticked, so the next round starts by itself.',
          'Open the Event timer on the laptop at the projector too. Everybody who is signed in sees the same countdown.',
          'Press **Start**.',
          'Use **Pause** and **Resume** for a break, and **Stop** at the end.'
        ], notes: [
          'A Recruitment Chair can do this alone. Admins can too. Everybody else can only watch.',
          'The rounds go on by themselves on every open page, also when this one is closed. With **Repeat after each cycle** they go on until somebody presses **Stop**, so press it at the end.',
          'Every open page beeps when a round or the switch time ends. Tap each page once first: until then the browser plays no sound, and the page says so. A phone that was locked shows the right round, but beeps only at the next change.',
          '**Reset** goes back to round 1 and waits. Press **Resume** to start it.',
          'There is no **Start** button and the boxes are locked? An old timer is still on. Press **Stop** first.'
        ] },
      { title: 'Close rush on the public site', page: 'site-admin', steps: [
          'At the top, choose **Rush is closed**.',
          'Read **Next semester, shown while closed**. It fills itself in. Correct it if it is wrong.',
          'Check that **Interest list link (Google Form)** still works. Visitors see it until the next rush.',
          'Press **Save changes**.'
        ], notes: [
          'Only an admin can open this page: the Regent, the Vice-Regent, the Standards Chair or the Technology Chair.',
          'Do not use **Clear everything saved here** to close rush. It deletes the interest list link too.'
        ] }
    ] },

    { id: 'tech', title: 'Technology Chair', who: ['technology_chair'], tasks: [
      { title: 'Get access when you take over', page: 'admin', steps: [
          'Sign in to the portal once. If you are new there, an admin approves you.',
          'An admin finds you on [User management](admin), presses the button under **Positions**, ticks Technology Chair and presses **Save**.',
          'The admin opens the same box again, presses **Make admin** and confirms. The position alone does not do that.',
          'Firebase: an Owner opens console.firebase.google.com, project thetatauzd-2ab25, Project settings, Users and permissions, and adds you as Owner.',
          'GitHub: an Owner of the organisation thetatauzd invites you under People and makes you Owner.',
          'Get into the other accounts with the outgoing chair. "Look after the accounts the site depends on" lists them.',
          'Read the [exec handover](https://github.com/thetatauzd/thetatauzd.github.io/blob/main/portal/docs/exec-handover.md): every page, the calendar of the year and the known gaps.'
        ], notes: [
          'Admins can read every excuse reason, and Firebase Owners the whole database. So the Owners are only you, the Standards Chair and regent@thetatauzd.org.'
        ] },
      { title: 'Look after the accounts the site depends on', steps: [
          'Firebase, project thetatauzd-2ab25: sign-in and all data of the portal. Without it the portal is gone. Owners: you, the Standards Chair and regent@thetatauzd.org.',
          'GitHub, organisation thetatauzd: the code, and the whole website runs from it. Its Owners are listed under People.',
          'regent@thetatauzd.org: the portal\'s emails, the newsletter, the chapter calendar, the uploaded resumes, reading slides and filling in sign-ups. The Regent has the sign-in.',
          'The domain thetatauzd.org: if it is not renewed, the website and the mailbox of regent@ stop. Look up the renewal date at the registrar once a year.',
          'The old chapter Gmail: its Drive holds older resumes of the Resume bank. If it is deleted, those links are dead.'
        ], notes: [
          'Ask the outgoing chair who has the sign-in of the registrar and of the old Gmail.',
          'When the Regent or the Standards Chair changes, hand over regent@ and the Firebase Owner seat in the same week.',
          'Never write a password or a sign-in on GitHub: it is public.'
        ] },
      { title: 'Change something on the site', steps: [
          'Look first if a page does it without code: [Website](site-admin) for rush, [Portal links](portal-links) for the links on Home, [Chapter settings](settings) for numbers and positions.',
          'For code read [CLAUDE.md](https://github.com/thetatauzd/thetatauzd.github.io/blob/main/CLAUDE.md), above all "Every change", then [portal/README.md](https://github.com/thetatauzd/thetatauzd.github.io/blob/main/portal/README.md).',
          'Copy the repository to your computer, which needs Git, Node and Python, and make a branch. Never work on main: main is the live site.',
          'Make the change, open the site on your computer and run the tests, as "Every change" says.',
          'Changed a script or a style of the portal: run node scripts/site-parts.js. It raises the ?v= number on every portal page, or phones would keep the old file.',
          'Open a pull request on GitHub and merge it when the tests are ok.',
          'Wait a few minutes, then check the live page on a phone, also with an account that is not an admin.'
        ], notes: [
          'The portal on your computer uses the live data: what you save there is real.',
          'The database rules are published apart from the code, only with the script: [Security Rules](https://github.com/thetatauzd/thetatauzd.github.io/blob/main/portal/README.md#security-rules).',
          'The repository is public. Never put names next to demerits or money in it, or phone numbers, emails or a copy of the data.'
        ] },
      { title: 'The site is down for everybody', steps: [
          'Open thetatauzd.org and thetatauzd.org/portal on a phone with mobile data. If both work, it is not everybody: see [Something is not working](#trouble).',
          'It began right after a change: open the last merged pull request on GitHub, press Revert and merge the new pull request. Wait a few minutes.',
          'The public pages are down too: look at [GitHub\'s status page](https://www.githubstatus.com), then whether the domain has run out at the registrar.',
          'Only the portal is down: open the Firebase console, Realtime Database, Usage. The free plan stops when the downloads of the month are used up.',
          'Usage looks normal: look at [Firebase\'s status page](https://status.firebase.google.com), then whether somebody published new database rules.'
        ], notes: [
          'Only emails, slides, the calendar or resumes fail: that is the script of regent@. Its messages are explained in [this list](https://github.com/thetatauzd/thetatauzd.github.io/blob/main/portal/apps-script/README.md#when-something-goes-wrong).'
        ] },
      { title: '"The regent@ script has to be updated"', steps: [
          'Do this with the Regent, who has the sign-in of regent@thetatauzd.org. Keep [After a change](https://github.com/thetatauzd/thetatauzd.github.io/blob/main/portal/apps-script/README.md#after-a-change) open: it has every step.',
          'On your computer, in the newest copy of the repository, run node scripts/regent-script.js --weekly and copy everything it prints. Never leave out --weekly.',
          'Signed in as regent@, open script.google.com and the project "Regent gateway" that is already there. Never make a new one.',
          'Paste it over everything in Code.gs and save. Then check appsscript.json, as step 3 of that list says.',
          'Choose setup, press Run and allow what Google asks. The log has to say "The script is complete." and nowhere "NOT COMPLETE".',
          'Press Deploy, Manage deployments, the pencil, New version, Deploy. Never "New deployment": the site would not find it.'
        ], notes: [
          'Also do it after every change to one of the files named at the top of that list, even when no page asks for it.'
        ] },
      { title: 'Clear the photos of last semester', page: 'semester#card-photos', steps: [
          'Do this once {now} is running and no excuse or hours from last semester are waiting any more.',
          'Under **Old photos** find last semester and press **Download zip**. It can take a minute.',
          'Open the zip and look if the photos are in it.',
          'Put it in the folder "Portal backups", under Exec in the chapter\'s shared Google Drive, never in one brothers can open.',
          'Press **Clear photos** next to last semester and confirm.'
        ], notes: [
          'This cannot be undone, and the zip is then the only copy. The requests and hours themselves stay.'
        ] },
      { title: 'Put new officers on the public pages', steps: [
          'On a branch, change the names under Officers in [scripts/site-parts/footer.html](https://github.com/thetatauzd/thetatauzd.github.io/blob/main/scripts/site-parts/footer.html).',
          'Run node scripts/site-parts.js to copy the footer into every public page. Never change one page by hand.',
          'Open a pull request, merge it and look at the bottom of thetatauzd.org a few minutes later.'
        ], notes: [
          'This is only the public site. What an officer can open comes from **Positions** on [User management](admin).'
        ] },
      { title: 'Hand over before you graduate', page: 'admin', steps: [
          'Do "Get access when you take over" with the new chair, while you still have everything.',
          'Go through "Look after the accounts the site depends on" together. Add them at the registrar.',
          'The new chair finds you on [User management](admin), opens the box under **Positions**, takes the tick off Technology Chair and presses **Save**.',
          'They open it again, press **Remove admin** and confirm. You cannot do that yourself.',
          'They take you out of the Owners of Firebase and GitHub.',
          'Open User management yourself: you have to land on the portal\'s home page.'
        ], notes: [
          'Your status becomes Alumni through your last semester update, or an admin sets it.'
        ] }
    ] },

    { id: 'trouble', title: 'Something is not working', who: [], tasks: [
      { title: '"This is taking longer than usual", or a page looks old', steps: [
          'Reload the page. This also helps with "Part of the page did not load", "Still loading" and a page that shows something old.',
          'Switch between wifi and mobile data and reload again.',
          '"We could not load your account" again and again: open thetatauzd.org/portal in another browser and sign in there.',
          'Still not working: ask somebody else to open the same page. Then tell the Technology Chair or write to regent@thetatauzd.org, and say if it fails for them too.'
        ], notes: [
          'Copy a long text before you reload: most forms do not keep it.',
          'Something was changed on the site and one phone still shows the old page after ten minutes and a reload: tell the Technology Chair.'
        ] },
      { title: 'Somebody cannot sign in or sees "Waiting for approval"', page: 'admin', steps: [
          'They open thetatauzd.org/portal in Safari or Chrome, not inside GroupMe or another app, and press **Sign in with Google** on the [sign-in page](login).',
          'They see "Waiting for approval": an admin looks for them under **Pending approval** on [User management](admin). If that box is not there, nobody is waiting.',
          'They are in that list: check the name and roll number, choose an answer under **Approve as** and press **Approve**. Their page then opens by itself.',
          'They are not in it: search the name under **Members**. The email under the name is the Google account they have to use.',
          'To change the account they open thetatauzd.org/portal, press **Sign out** on the waiting page and sign in with that one.',
          'They are in neither list: on the waiting page they tap the Theta Tau logo, fill in the form and press **Submit for approval** on the [sign-in page](login).'
        ], notes: [
          'The sign-up form shows for somebody who has an account already: they picked another Google account. Do not let them sign up twice: they press **Use another account** on the [sign-in page](login) and pick the right one.',
          'Google asks every time which account to use. The right one is not in its list? They tap **Use another account** in the Google window and sign in there.',
          'Still stuck: ask the Technology Chair or write to regent@thetatauzd.org.'
        ] },
      { title: 'A page is missing from the menu', page: 'admin', steps: [
          'On a phone tap **Menu**, then **Officer tools**: the officer pages are folded in there.',
          'Reload the page. A new position shows only after that.',
          'Still missing: an admin finds the person on [User management](admin) and checks **Status** and **Positions**. On a phone tap **Edit** under the name first.',
          'The position is missing: press the button under **Positions**, tick it and press **Save**. The person reloads the portal.',
          'The position is there: open **Refresh everyone\'s permissions** and press **Recompute permissions from positions**. The person reloads the portal.',
          'Still missing: the position does not open that page. An admin can change it under **Positions** on [Chapter settings](settings), then reloads User management and does step 5 again.'
        ], notes: [
          'Only Active brothers have the forms for excuses and PD hours. Active brothers and pledges have the one for service hours. Pledges have the Weekly form, and do not see Voting or the chapter minutes.',
          'The Admin menu is only for admins: the Regent, the Vice-Regent, the Standards Chair and the Technology Chair.'
        ] },
      { title: '"... has started. Reload this page, then send it again."', steps: [
          'A new semester began while the page was open, and nothing was saved. Copy what you typed.',
          'Taking roll: write down who was absent. The message lists the names.',
          'Reload the page.',
          'Type it in again and send it. For a roll that counts for the new semester, add the event on [Attendance](attendance) first.'
        ], notes: [
          'Hours from before the new semester cannot be sent any more. Ask the Standards Chair, who can correct the demerits carried in.'
        ] },
      { title: 'The portal opens the semester update every time', steps: [
          'Fill in the [semester update](update) and press **Send**. The portal stops asking once it is sent.',
          'It stays on the page: read the red line above a field or under **Send**, correct what it names and press **Send** again.',
          'It cannot be sent: press **Go on to the portal**, which shows up then. That tab does not ask again for 12 hours.',
          'Exec can send it for somebody: on [Brother updates](brother-updates) open **Not sent yet** and press **Fill in for them**.'
        ], notes: [
          'Alumni are not asked. If one is, their status is wrong: an admin changes it on [User management](admin).',
          'Voting, Attendance and the Event timer always open, also before the update is sent.',
          'Still stuck: ask the Technology Chair or write to regent@thetatauzd.org.'
        ] },
      { title: 'A brother says their demerits or hours are wrong', page: 'tracker', steps: [
          'They open [Stats](tracker) and read **Demerit history**: every change with its date and reason.',
          'Hours: look at the entry under **Service hours** or **PD hours**. Only approved ones count, and a denied one can have a note that says why.',
          'Wrong mark at an event: the Scribe opens the event on [Attendance](attendance), corrects it and presses **Save attendance**.',
          'Excuses, adjustments and demerits from last semester: the Standards Chair, on [Demerits](standards-board).',
          'Service hours: the Community Service Chair. PD hours: the Professional Development Chair. Dues and late fees: the Treasurer.',
          'They reload Stats. The total follows by itself.'
        ] },
      { title: 'A photo cannot be sent', steps: [
          '"This browser could not open that picture" or "That file is not a picture": open the picture on the phone, take a screenshot and add that.',
          '"Hang on, your photo is still being prepared": wait until the small picture shows, then send again.',
          '"Up to 3 photos": take one off with the × on it first.',
          'Hours without a photo: type who can vouch for you on [Log service hours](log-service) or [Log PD hours](log-pd), and send.',
          'An excuse without a photo: send it. The photo is optional.'
        ], notes: [
          'Still stuck: ask the Technology Chair or write to regent@thetatauzd.org.'
        ] },
      { title: 'An email did not arrive', page: 'email', steps: [
          'They search their mailbox and the spam folder for regent@thetatauzd.org.',
          'They check the right mailbox: the email goes to the Google account they sign in to the portal with. An admin sees it under their name on [User management](admin).',
          'Exec looks under **Sent** on [Email the chapter](email). "40 of 62" means that 22 people do not have it yet.',
          'Press **Send to the other ...** there. If regent@ has no emails left today, do it tomorrow.',
          'Chapter minutes: open them on [Write minutes](minutes-edit) and press **Email brothers** again.'
        ], notes: [
          'Nobody gets the same email twice.',
          'Look which group it went to. Chapter minutes never go to pledges or Alumni.',
          'The newsletter has its own list: people sign up for it on the public Newsletters page.',
          'Still stuck: ask the Technology Chair or write to regent@thetatauzd.org.'
        ] }
    ] }
  ];
})(typeof window !== 'undefined' ? window : this);
