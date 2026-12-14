import AppIntents
import ExtensionFoundation
import Foundation

@main
struct SlickIntents: AppIntentsExtension {}

private func sharedDirectory() throws -> URL {
    guard let marker = Bundle.main.url(forResource: "group", withExtension: "txt") else {
        throw CocoaError(.fileNoSuchFile)
    }
    let group = try String(contentsOf: marker, encoding: .utf8)
    if group == "local", let home = getpwuid(getuid())?.pointee.pw_dir {
        return URL(fileURLWithPath: String(cString: home))
            .appendingPathComponent("Library/Application Support/Slick/FocusFilter")
    }
    guard let directory = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else {
        throw CocoaError(.fileNoSuchFile)
    }
    return directory
}

private struct FocusProfile: Decodable {
    let id: String
    let name: String
}

private func loadProfiles() throws -> [FocusProfile] {
    let url = try sharedDirectory().appendingPathComponent("profiles.json")
    do {
        return try JSONDecoder().decode([FocusProfile].self, from: Data(contentsOf: url))
    } catch CocoaError.fileReadNoSuchFile {
        return []
    }
}

struct ProfileOptions: DynamicOptionsProvider {
    func results() async throws -> ItemCollection<String> {
        let items = try loadProfiles().map { IntentItem($0.id, title: "\($0.name)") }
        return ItemCollection(sections: [ItemSection(items: items)])
    }
}

struct SlickFocusFilter: SetFocusFilterIntent {
    static let title: LocalizedStringResource = "Set Focus Profile"
    static let description = IntentDescription("Choose a profile from Slick’s Focus Profiles plugin.")

    @Parameter(title: "Profile", optionsProvider: ProfileOptions()) var profile: String?

    var displayRepresentation: DisplayRepresentation {
        let name = profile.flatMap { id in (try? loadProfiles())?.first { $0.id == id }?.name }
        return DisplayRepresentation(title: "Set Focus Profile", subtitle: name.map { "\($0)" })
    }

    func perform() async throws -> some IntentResult {
        let directory = try sharedDirectory()
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        let selection = ["id": profile ?? "", "revision": UUID().uuidString]
        try JSONEncoder().encode(selection).write(to: directory.appendingPathComponent("active.json"), options: .atomic)
        return .result()
    }
}
