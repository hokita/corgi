import { describe, expect, it } from 'vitest'
import { OPENUI_LEGACY_COMPONENTS, OPENUI_LIBRARY_COMPONENTS } from './openuiLibraryDefinition'
import { OPENUI_SUMMARY_FIELDS, openUISummary } from './openuiProgram'

interface Sample {
  source: string
  shows: string[]
  hides?: string[]
}

const card = (...lines: string[]) => lines.join('\n')

const form = (control: string) =>
  card(
    'root = Card([f])',
    `f = Form("form_id", Buttons([Button("Send")]), [FormControl("Field label", ${control}, "Field hint")])`
  )

const SAMPLES: Record<string, Sample> = {
  Card: {
    source:
      'root = Card([TextContent("Body")], [{title: "Source title", sourceName: "Source site", url: "https://s.example/a"}])',
    shows: ['Body', 'Source site', '[Source title](https://s.example/a)'],
  },
  CardHeader: {
    source: 'root = Card([CardHeader("Header title", "Header subtitle")])',
    shows: ['Header title', 'Header subtitle'],
  },
  TextContent: {
    source: 'root = Card([TextContent("Plain text", "large-heavy")])',
    shows: ['Plain text'],
    hides: ['large-heavy'],
  },
  MarkDownRenderer: {
    source: 'root = Card([MarkDownRenderer("**Markdown** text", "card")])',
    shows: ['**Markdown** text'],
    hides: ['card'],
  },
  Callout: {
    source: 'root = Card([Callout("warning", "Callout title", "Callout description")])',
    shows: ['Callout title', 'Callout description'],
    hides: ['warning'],
  },
  Separator: {
    source: 'root = Card([TextContent("Above"), Separator("horizontal"), TextContent("Below")])',
    shows: ['Above', 'Below'],
    hides: ['horizontal'],
  },
  Table: {
    source:
      'root = Card([Table([Col("City", ["Tokyo", "Osaka"]), Col("Rent", [152000, 98000], "number")])])',
    shows: ['| City | Rent |', '| Tokyo | 152,000 |', '| Osaka | 98,000 |'],
  },
  Col: {
    source: 'root = Card([Table([Col("Only column", ["Cell A", "Cell B"])])])',
    shows: ['| Only column |', '| Cell A |', '| Cell B |'],
    hides: ['string'],
  },
  BarChart: {
    source:
      'root = Card([BarChart(["Q1", "Q2"], [Series("Sales", [1, 2])], "stacked", "Quarter", "Units", 320)])',
    shows: ['Q1', 'Q2', 'Sales: 1, 2', 'Quarter', 'Units'],
    hides: ['stacked', '320'],
  },
  LineChart: {
    source:
      'root = Card([LineChart(["Mon", "Tue"], [Series("Visits", [10, null])], "natural", "Day", "Count", 240)])',
    shows: ['Mon', 'Tue', 'Visits: 10, –', 'Day', 'Count'],
    hides: ['natural', '240'],
  },
  Series: {
    source: 'root = Card([BarChart(["A"], [Series("Named series", [7])])])',
    shows: ['Named series: 7'],
  },
  PieChart: {
    source: 'root = Card([PieChart(["Rent", "Food"], [98000, 52000], "donut", "semiCircular")])',
    shows: ['Rent: 98000', 'Food: 52000'],
    hides: ['donut', 'semiCircular'],
  },
  Slice: {
    source: 'root = Card([Slice("Slice name", 42)])',
    shows: ['Slice name: 42'],
  },

  Form: {
    source: form('Input("field_id", "Placeholder text")'),
    shows: ['Field label', 'Placeholder text', 'Field hint', 'Send'],
    hides: ['form_id', 'field_id'],
  },
  FormControl: {
    source: form('TextArea("notes_id", "Notes placeholder")'),
    shows: ['Field label', 'Field hint'],
  },
  Input: {
    source: form('Input("email_id", "you@example.com", "email", {required: true})'),
    shows: ['you@example.com'],
    hides: ['email_id', 'email\n', 'true'],
  },
  TextArea: {
    source: form('TextArea("notes_id", "Tell us more", 4)'),
    shows: ['Tell us more'],
    hides: ['notes_id', '4'],
  },
  Select: {
    source: form('Select("city_id", [SelectItem("tokyo", "Tokyo option")], "Pick a city")'),
    shows: ['Tokyo option', 'Pick a city'],
    hides: ['city_id', 'tokyo\n'],
  },
  SelectItem: {
    source: form(
      'Select("s_id", [SelectItem("v_one", "Option one"), SelectItem("v_two", "Option two")])'
    ),
    shows: ['Option one', 'Option two'],
    hides: ['v_one', 'v_two'],
  },
  Slider: {
    source: form('Slider("budget_id", "continuous", 1000, 50000, 1000, [20000], "Daily budget")'),
    shows: ['Daily budget', '1000', '50000'],
    hides: ['budget_id', 'continuous'],
  },
  CheckBoxGroup: {
    source: form(
      'CheckBoxGroup("g_id", [CheckBoxItem("Temples", "temples_id", false, "Old ones")])'
    ),
    shows: ['Temples', 'Old ones'],
    hides: ['g_id', 'temples_id'],
  },
  CheckBoxItem: {
    source: form('CheckBoxGroup("g_id", [CheckBoxItem("Food", "food_id", true, "Markets")])'),
    shows: ['Food', 'Markets'],
    hides: ['food_id', 'true'],
  },
  RadioGroup: {
    source: form(
      'RadioGroup("pace_id", [RadioItem("Relaxed", "relaxed_v", "Slow days")], "relaxed_v")'
    ),
    shows: ['Relaxed', 'Slow days'],
    hides: ['pace_id', 'relaxed_v'],
  },
  RadioItem: {
    source: form('RadioGroup("p_id", [RadioItem("Packed", "packed_v", "Busy days")])'),
    shows: ['Packed', 'Busy days'],
    hides: ['packed_v'],
  },
  Button: {
    source:
      'root = Card([Buttons([Button("Ask more", @ToAssistant("Tell me more"), "secondary", "normal", "small"), Button("Open site", @OpenUrl("https://b.example/x"))])])',
    shows: ['Ask more', '[Open site](https://b.example/x)'],
    hides: ['secondary', 'normal', 'small'],
  },
  Buttons: {
    source: 'root = Card([Buttons([Button("First"), Button("Second")], "column")])',
    shows: ['First', 'Second'],
    hides: ['column'],
  },
  Icon: {
    source: 'root = Card([Tag("With icon", Icon("flame", "food"))])',
    shows: ['With icon'],
    hides: ['flame', 'food'],
  },

  ListBlock: {
    source:
      'root = Card([ListBlock([ListItem("Item one"), ListItem("Item two")], "number", "small")])',
    shows: ['Item one', 'Item two'],
    hides: ['number', 'small'],
  },
  ListItem: {
    source:
      'root = Card([ListBlock([ListItem("Shop", "Near the station", "Open map", @OpenUrl("https://m.example/s"))])])',
    shows: ['Shop', 'Near the station', '[Open map](https://m.example/s)'],
  },
  Tabs: {
    source: 'root = Card([Tabs([TabItem("t1", "First tab", [TextContent("Tab body")])])])',
    shows: ['First tab', 'Tab body'],
    hides: ['t1'],
  },
  TabItem: {
    source:
      'root = Card([Tabs([TabItem("id_a", "Tab A", [TextContent("A body")]), TabItem("id_b", "Tab B", [TextContent("B body")])])])',
    shows: ['Tab A', 'A body', 'Tab B', 'B body'],
    hides: ['id_a', 'id_b'],
  },
  Accordion: {
    source:
      'root = Card([Accordion([AccordionItem("a1", "Section", [TextContent("Section body")])])])',
    shows: ['Section', 'Section body'],
    hides: ['a1'],
  },
  AccordionItem: {
    source: 'root = Card([Accordion([AccordionItem("x_id", "Why", [TextContent("Because")])])])',
    shows: ['Why', 'Because'],
    hides: ['x_id'],
  },
  Steps: {
    source:
      'root = Card([Steps([StepsItem("Step one", "Do this"), StepsItem("Step two", "Then that")])])',
    shows: ['Step one', 'Do this', 'Step two', 'Then that'],
  },
  StepsItem: {
    source: 'root = Card([Steps([StepsItem("Create", "Run venv")])])',
    shows: ['Create', 'Run venv'],
  },
  TagBlock: {
    source: 'root = Card([TagBlock(["Vegan", "Open late"], "lg")])',
    shows: ['Vegan', 'Open late'],
    hides: ['lg'],
  },
  Tag: {
    source: 'root = Card([Tag("Hot pick", Icon("star"), "md", "warning")])',
    shows: ['Hot pick'],
    hides: ['star', 'md', 'warning'],
  },

  Diagram: {
    source:
      'root = Card([Diagram("flowchart", "Flow", null, [{id: "a", label: "Start here"}, {id: "b", label: "End here"}], [{from: "a", to: "b", label: "next"}])])',
    shows: ['**Flow**', 'Start here', '- next → End here'],
  },
  Sequence: {
    source:
      'root = Card([Sequence("Calls", [{id: "c", label: "Client"}, {id: "s", label: "Server"}], [{from: "c", to: "s", label: "GET /"}])])',
    shows: ['**Calls**', 'Client', 'Server', 'GET /'],
  },
  Flashcards: {
    source: 'root = Card([Flashcards("Deck", [{front: "Front side", back: "Back side"}])])',
    shows: ['Deck', 'Front side', 'Back side'],
  },
}

describe('openUISummary coverage', () => {
  it('leaves out a FollowUpBlock and its items: corgi shows suggestions as chips', () => {
    const summary = openUISummary(
      card(
        'root = Card([TextContent("Body"), more])',
        'more = FollowUpBlock([FollowUpItem("Follow-up one"), FollowUpItem("Follow-up two")])'
      )
    )
    expect(summary).toBe('Body')
  })

  it('has a sample for every library component', () => {
    expect(Object.keys(SAMPLES).sort()).toEqual([...OPENUI_LIBRARY_COMPONENTS].sort())
  })

  it('declares how every library component is summarised', () => {
    expect(Object.keys(OPENUI_SUMMARY_FIELDS).sort()).toEqual(
      [...OPENUI_LIBRARY_COMPONENTS, ...OPENUI_LEGACY_COMPONENTS].sort()
    )
  })

  it.each(Object.entries(SAMPLES))(
    '%s: visible content appears, ids and layout do not',
    (_name, sample) => {
      const summary = openUISummary(sample.source)
      for (const text of sample.shows) expect(summary).toContain(text)
      for (const text of sample.hides ?? []) expect(`${summary}\n`).not.toContain(text)
    }
  )
})
