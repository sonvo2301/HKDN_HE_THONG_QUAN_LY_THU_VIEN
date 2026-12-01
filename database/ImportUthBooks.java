import javax.xml.XMLConstants;
import javax.xml.parsers.DocumentBuilder;
import javax.xml.parsers.DocumentBuilderFactory;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Types;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import org.w3c.dom.Document;
import org.w3c.dom.Element;
import org.w3c.dom.Node;
import org.w3c.dom.NodeList;

/**
 * Zero-dependency CLI utility for parsing UTH library Excel (.xlsx) catalogs,
 * generating an idempotent UTF-8 BOM SQL Server seed file, and optionally
 * batch-inserting directly into SQL Server (dbo.books) via JDBC.
 *
 * Usage:
 *   java database\ImportUthBooks.java <input.xlsx> [output.sql] [--import-db]
 */
public class ImportUthBooks {

    private static final Pattern DOC_CODE_PATTERN = Pattern.compile("^UTH-([A-Z]+)-(\\d+)$");
    private static final Pattern SHEET_PATH_PATTERN = Pattern.compile("^xl/worksheets/sheet(\\d+)\\.xml$");
    private static final Pattern CELL_REF_PATTERN = Pattern.compile("^([A-Z]+)(\\d+)$");
    private static final Set<String> VALID_SHELVES = Set.of(
            "A1", "A2", "A3", "B1", "B2", "B3", "C1", "C2", "C3", "D1", "D2", "D3"
    );
    private static final String DEFAULT_OUTPUT_SQL = "database/seed_uth_2000_books.sql";
    private static final int SQL_GO_BATCH_SIZE = 100;
    private static final int JDBC_BATCH_SIZE = 100;

    private record BookRecord(
            String documentCode,
            String category,
            String title,
            String author,
            String publisher,
            Integer publishYear,
            String description,
            int totalQuantity,
            int availableQuantity,
            String coverImage,
            String shelfLocation
    ) {}

    public static void main(String[] args) {
        Path inputXlsx = null;
        Path outputSql = Paths.get(DEFAULT_OUTPUT_SQL);
        boolean importDb = false;
        int positionalCount = 0;

        for (String arg : args) {
            if ("-h".equals(arg) || "--help".equals(arg)) {
                printUsage();
                return;
            }
            if ("--import-db".equals(arg)) {
                importDb = true;
            } else if (positionalCount == 0) {
                inputXlsx = Paths.get(arg);
                positionalCount++;
            } else if (positionalCount == 1) {
                outputSql = Paths.get(arg);
                positionalCount++;
            } else {
                System.err.println("Unexpected argument: " + arg);
                printUsage();
                System.exit(1);
            }
        }

        if (inputXlsx == null) {
            System.err.println("Missing required <input.xlsx> path.");
            printUsage();
            System.exit(1);
        }

        if (!Files.isRegularFile(inputXlsx)) {
            System.err.println("Input .xlsx file not found: " + inputXlsx.toAbsolutePath());
            System.exit(1);
        }

        try {
            List<BookRecord> books = parseXlsx(inputXlsx);
            System.out.println("Parsed valid UTH book rows: " + books.size());
            if (books.isEmpty()) {
                System.err.println("No rows matched document_code pattern UTH-<PREFIX>-<NUM>. Aborting.");
                System.exit(1);
            }

            writeSqlFile(outputSql, books);
            System.out.println("Generated UTF-8 BOM SQL seed file: " + outputSql.toAbsolutePath());

            if (importDb) {
                importToDatabase(books);
            }
        } catch (Exception ex) {
            System.err.println("Import failed: " + ex.getMessage());
            ex.printStackTrace(System.err);
            System.exit(1);
        }
    }

    private static void printUsage() {
        System.out.println("Usage:");
        System.out.println("  java database\\ImportUthBooks.java <input.xlsx> [output.sql] [--import-db]");
        System.out.println();
        System.out.println("Environment overrides for --import-db:");
        System.out.println("  DB_HOST (default localhost), DB_PORT (default 1433),");
        System.out.println("  DB_NAME (default library_db), DB_USER (default sa), DB_PASSWORD (default 123456)");
    }

    private static List<BookRecord> parseXlsx(Path xlsxPath) throws Exception {
        DocumentBuilder builder = createSecureDocumentBuilder();
        List<BookRecord> books = new ArrayList<>();

        try (ZipFile zip = new ZipFile(xlsxPath.toFile(), StandardCharsets.UTF_8)) {
            List<String> sharedStrings = readSharedStrings(zip, builder);
            List<? extends ZipEntry> sheetEntries = zip.stream()
                    .filter(entry -> !entry.isDirectory() && SHEET_PATH_PATTERN.matcher(entry.getName()).matches())
                    .sorted(Comparator.comparingInt(entry -> extractSheetIndex(entry.getName())))
                    .toList();

            if (sheetEntries.isEmpty()) {
                throw new IOException("No worksheet XML files found inside " + xlsxPath);
            }

            for (ZipEntry sheetEntry : sheetEntries) {
                try (InputStream is = zip.getInputStream(sheetEntry)) {
                    Document doc = builder.parse(is);
                    NodeList rowNodes = doc.getElementsByTagName("row");
                    for (int i = 0; i < rowNodes.getLength(); i++) {
                        Element rowEl = (Element) rowNodes.item(i);
                        List<String> cells = extractRowCells(rowEl, sharedStrings);
                        if (cells.isEmpty()) {
                            continue;
                        }

                        String col4Code = getCell(cells, 4);
                        Matcher newFormatMatcher = DOC_CODE_PATTERN.matcher(col4Code);
                        if (newFormatMatcher.matches()) {
                            books.add(normalizeRow(cells, newFormatMatcher.group(1), true));
                            continue;
                        }

                        String col0Code = getCell(cells, 0);
                        Matcher legacyMatcher = DOC_CODE_PATTERN.matcher(col0Code);
                        if (legacyMatcher.matches()) {
                            books.add(normalizeRow(cells, legacyMatcher.group(1), false));
                        }
                    }
                }
            }
        }

        return books;
    }

    private static DocumentBuilder createSecureDocumentBuilder() throws Exception {
        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
        factory.setFeature(XMLConstants.FEATURE_SECURE_PROCESSING, true);
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        factory.setExpandEntityReferences(false);
        factory.setNamespaceAware(false);
        return factory.newDocumentBuilder();
    }

    private static int extractSheetIndex(String name) {
        Matcher m = SHEET_PATH_PATTERN.matcher(name);
        return m.matches() ? Integer.parseInt(m.group(1)) : Integer.MAX_VALUE;
    }

    private static List<String> readSharedStrings(ZipFile zip, DocumentBuilder builder) throws Exception {
        List<String> strings = new ArrayList<>();
        ZipEntry entry = zip.getEntry("xl/sharedStrings.xml");
        if (entry == null) {
            return strings;
        }

        try (InputStream is = zip.getInputStream(entry)) {
            Document doc = builder.parse(is);
            NodeList siNodes = doc.getElementsByTagName("si");
            for (int i = 0; i < siNodes.getLength(); i++) {
                Element si = (Element) siNodes.item(i);
                strings.add(extractRichText(si));
            }
        }
        return strings;
    }

    private static String extractRichText(Element container) {
        StringBuilder sb = new StringBuilder();
        NodeList children = container.getChildNodes();
        for (int i = 0; i < children.getLength(); i++) {
            Node child = children.item(i);
            if (child.getNodeType() != Node.ELEMENT_NODE) {
                continue;
            }
            String tag = child.getNodeName();
            if ("t".equals(tag)) {
                sb.append(child.getTextContent());
            } else if ("r".equals(tag)) {
                NodeList runChildren = child.getChildNodes();
                for (int j = 0; j < runChildren.getLength(); j++) {
                    Node runChild = runChildren.item(j);
                    if (runChild.getNodeType() == Node.ELEMENT_NODE && "t".equals(runChild.getNodeName())) {
                        sb.append(runChild.getTextContent());
                    }
                }
            }
        }
        return sb.toString();
    }

    private static List<String> extractRowCells(Element rowEl, List<String> sharedStrings) {
        List<String> values = new ArrayList<>();
        NodeList cellNodes = rowEl.getElementsByTagName("c");
        int fallbackIndex = 0;

        for (int i = 0; i < cellNodes.getLength(); i++) {
            Element cellEl = (Element) cellNodes.item(i);
            String ref = cellEl.getAttribute("r");
            int colIdx = resolveColumnIndex(ref, fallbackIndex);
            fallbackIndex = colIdx + 1;

            while (values.size() <= colIdx) {
                values.add("");
            }

            String type = cellEl.getAttribute("t");
            String value = readCellValue(cellEl, type, sharedStrings);
            values.set(colIdx, value);
        }

        return values;
    }

    private static int resolveColumnIndex(String cellRef, int fallbackIndex) {
        if (cellRef == null || cellRef.isEmpty()) {
            return fallbackIndex;
        }
        Matcher m = CELL_REF_PATTERN.matcher(cellRef);
        if (!m.matches()) {
            return fallbackIndex;
        }
        String letters = m.group(1);
        int col = 0;
        for (int i = 0; i < letters.length(); i++) {
            col = col * 26 + (letters.charAt(i) - 'A' + 1);
        }
        return col - 1;
    }

    private static String readCellValue(Element cellEl, String type, List<String> sharedStrings) {
        if ("inlineStr".equals(type)) {
            NodeList isNodes = cellEl.getElementsByTagName("is");
            if (isNodes.getLength() > 0) {
                return extractRichText((Element) isNodes.item(0));
            }
            return "";
        }

        NodeList vNodes = cellEl.getElementsByTagName("v");
        if (vNodes.getLength() == 0) {
            return "";
        }
        String raw = vNodes.item(0).getTextContent();
        if ("s".equals(type)) {
            int idx = Integer.parseInt(raw.trim());
            return (idx >= 0 && idx < sharedStrings.size()) ? sharedStrings.get(idx) : "";
        }
        return raw != null ? raw : "";
    }

    private static String getCell(List<String> cells, int index) {
        if (index < 0 || index >= cells.size() || cells.get(index) == null) {
            return "";
        }
        return cells.get(index).trim();
    }

    private static BookRecord normalizeRow(List<String> cells, String prefix, boolean isNew11Column) {
        String rawDocCode   = isNew11Column ? getCell(cells, 4)  : getCell(cells, 0);
        String rawCategory  = isNew11Column ? getCell(cells, 3)  : getCell(cells, 1);
        String rawTitle     = isNew11Column ? getCell(cells, 1)  : getCell(cells, 2);
        String rawAuthor    = isNew11Column ? getCell(cells, 2)  : getCell(cells, 3);
        String rawPublisher = isNew11Column ? getCell(cells, 6)  : getCell(cells, 4);
        String rawYear      = isNew11Column ? getCell(cells, 7)  : getCell(cells, 5);
        String rawDesc      = isNew11Column ? getCell(cells, 8)  : getCell(cells, 6);
        String rawQty       = isNew11Column ? getCell(cells, 10) : getCell(cells, 7);
        String rawCover     = isNew11Column ? getCell(cells, 9)  : getCell(cells, 8);
        String rawShelf     = isNew11Column ? getCell(cells, 5)  : "";

        String documentCode = truncate(rawDocCode, 50);
        String category = truncate(nonBlankOrDefault(rawCategory, "Tài liệu UTH"), 100);
        String cleanTitle = rawTitle.replaceAll("[\\r\\n]+", " ").replaceAll("\\s{2,}", " ").trim();
        String title = truncate(nonBlankOrDefault(cleanTitle, documentCode), 255);
        String author = truncate(nonBlankOrDefault(rawAuthor, "Nhiều tác giả"), 150);
        String publisher = ("Chưa cập nhật".equalsIgnoreCase(rawPublisher) || "Chưa rõ".equalsIgnoreCase(rawPublisher))
                ? null
                : truncateOrNull(rawPublisher, 150);
        Integer publishYear = parseYear(rawYear);
        String description = blankToNull(rawDesc);
        int totalQty = parseQuantity(rawQty);
        String coverImage = isHttpUrl(rawCover) ? truncateOrNull(rawCover, 500) : null;
        String normalizedShelf = rawShelf.trim().toUpperCase();
        String shelfLocation = VALID_SHELVES.contains(normalizedShelf)
                ? normalizedShelf
                : mapShelfLocation(prefix);

        return new BookRecord(
                documentCode,
                category,
                title,
                author,
                publisher,
                publishYear,
                description,
                totalQty,
                totalQty,
                coverImage,
                shelfLocation
        );
    }

    private static boolean isHttpUrl(String value) {
        if (value == null || value.isEmpty()) {
            return false;
        }
        String lower = value.toLowerCase();
        return lower.startsWith("http://") || lower.startsWith("https://");
    }

    private static String mapShelfLocation(String prefix) {
        return switch (prefix) {
            case "CNTT" -> "A1";
            case "DDT" -> "A2";
            case "CK" -> "A3";
            case "LOG" -> "B1";
            case "KTVT" -> "B2";
            case "HH" -> "B3";
            case "CT" -> "C1";
            case "KTXD" -> "C2";
            case "MT" -> "C3";
            case "KHCB" -> "D1";
            case "NN" -> "D2";
            case "LLCT" -> "D3";
            default -> "D1";
        };
    }

    private static Integer parseYear(String raw) {
        if (raw.isEmpty()) {
            return null;
        }
        try {
            int year = (int) Math.round(Double.parseDouble(raw));
            return (year >= 1900 && year <= 2100) ? year : null;
        } catch (NumberFormatException ex) {
            return null;
        }
    }

    private static int parseQuantity(String raw) {
        if (raw.isEmpty()) {
            return 1;
        }
        try {
            int qty = (int) Math.round(Double.parseDouble(raw));
            return qty > 0 ? qty : 1;
        } catch (NumberFormatException ex) {
            return 1;
        }
    }

    private static String nonBlankOrDefault(String value, String fallback) {
        return value.isEmpty() ? fallback : value;
    }

    private static String blankToNull(String value) {
        return value.isEmpty() ? null : value;
    }

    private static String truncate(String value, int maxLen) {
        return value.length() <= maxLen ? value : value.substring(0, maxLen);
    }

    private static String truncateOrNull(String value, int maxLen) {
        if (value.isEmpty()) {
            return null;
        }
        return truncate(value, maxLen);
    }

    private static void writeSqlFile(Path outputSql, List<BookRecord> books) throws IOException {
        Path parent = outputSql.getParent();
        if (parent != null) {
            Files.createDirectories(parent);
        }

        try (BufferedWriter writer = Files.newBufferedWriter(outputSql, StandardCharsets.UTF_8)) {
            // Write UTF-8 BOM so SSMS/sqlcmd preserves Vietnamese diacritics reliably.
            writer.write('\uFEFF');

            writer.write("-- Auto-generated UTH catalog seed script (" + books.size() + " books)\n");
            writer.write("USE [library_db];\nGO\nSET NOCOUNT ON;\nGO\n\n");

            int count = 0;
            for (BookRecord book : books) {
                writer.write("IF NOT EXISTS (SELECT 1 FROM dbo.books WHERE document_code = ");
                writer.write(toVarcharLiteral(book.documentCode()));
                writer.write(")\nINSERT INTO dbo.books (title, author, category, document_code, shelf_location, publisher, publish_year, description, cover_image, total_quantity, available_quantity) VALUES (");
                writer.write(toNvarcharLiteral(book.title()));
                writer.write(", ");
                writer.write(toNvarcharLiteral(book.author()));
                writer.write(", ");
                writer.write(toNvarcharLiteral(book.category()));
                writer.write(", ");
                writer.write(toVarcharLiteral(book.documentCode()));
                writer.write(", ");
                writer.write(toVarcharLiteral(book.shelfLocation()));
                writer.write(", ");
                writer.write(toNvarcharLiteral(book.publisher()));
                writer.write(", ");
                writer.write(book.publishYear() != null ? book.publishYear().toString() : "NULL");
                writer.write(", ");
                writer.write(toNvarcharLiteral(book.description()));
                writer.write(", ");
                writer.write(toVarcharLiteral(book.coverImage()));
                writer.write(", ");
                writer.write(Integer.toString(book.totalQuantity()));
                writer.write(", ");
                writer.write(Integer.toString(book.availableQuantity()));
                writer.write(");\n");

                count++;
                if (count % SQL_GO_BATCH_SIZE == 0) {
                    writer.write("GO\n");
                }
            }

            if (count % SQL_GO_BATCH_SIZE != 0) {
                writer.write("GO\n");
            }
            writer.write("\nSELECT COUNT(*) AS total_books FROM dbo.books;\nGO\n");
        }
    }

    private static String toVarcharLiteral(String value) {
        if (value == null) {
            return "NULL";
        }
        String normalized = value.replace("\r\n", " ").replace("\r", " ").replace("\n", " ").replace("'", "''");
        return "'" + normalized + "'";
    }

    private static String toNvarcharLiteral(String value) {
        if (value == null) {
            return "NULL";
        }
        String normalized = value.replace("\r\n", "\n").replace("\r", "\n");
        String escaped = normalized.replace("'", "''").replace("\n", "' + CHAR(10) + N'");
        return "N'" + escaped + "'";
    }

    private static void importToDatabase(List<BookRecord> books) throws Exception {
        try {
            Class.forName("com.microsoft.sqlserver.jdbc.SQLServerDriver");
        } catch (ClassNotFoundException ex) {
            throw new IllegalStateException(
                    "SQL Server JDBC driver not found on classpath. Pass -cp \"<path-to-mssql-jdbc.jar>\" when running with --import-db.",
                    ex
            );
        }

        String host = envOrDefault("DB_HOST", "localhost");
        String port = envOrDefault("DB_PORT", "1433");
        String dbName = envOrDefault("DB_NAME", "library_db");
        String user = envOrDefault("DB_USER", "sa");
        String password = envOrDefault("DB_PASSWORD", "123456");

        String jdbcUrl = String.format(
                "jdbc:sqlserver://%s:%s;databaseName=%s;encrypt=true;trustServerCertificate=true;sendStringParametersAsUnicode=true",
                host, port, dbName
        );

        System.out.println("Connecting to SQL Server: " + host + ":" + port + "/" + dbName + " as " + user);

        try (Connection conn = DriverManager.getConnection(jdbcUrl, user, password)) {
            conn.setAutoCommit(false);

            Set<String> existingCodes = loadExistingDocumentCodes(conn);
            System.out.println("Existing document_code rows in dbo.books: " + existingCodes.size());

            String insertSql = "INSERT INTO dbo.books "
                    + "(title, author, category, document_code, shelf_location, publisher, publish_year, description, cover_image, total_quantity, available_quantity) "
                    + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

            int inserted = 0;
            int skipped = 0;
            int pendingBatch = 0;

            try (PreparedStatement ps = conn.prepareStatement(insertSql)) {
                for (BookRecord book : books) {
                    if (existingCodes.contains(book.documentCode())) {
                        skipped++;
                        continue;
                    }

                    ps.setNString(1, book.title());
                    ps.setNString(2, book.author());
                    ps.setNString(3, book.category());
                    ps.setString(4, book.documentCode());
                    ps.setString(5, book.shelfLocation());

                    if (book.publisher() != null) {
                        ps.setNString(6, book.publisher());
                    } else {
                        ps.setNull(6, Types.NVARCHAR);
                    }

                    if (book.publishYear() != null) {
                        ps.setInt(7, book.publishYear());
                    } else {
                        ps.setNull(7, Types.INTEGER);
                    }

                    if (book.description() != null) {
                        ps.setNString(8, book.description());
                    } else {
                        ps.setNull(8, Types.NVARCHAR);
                    }

                    if (book.coverImage() != null) {
                        ps.setString(9, book.coverImage());
                    } else {
                        ps.setNull(9, Types.VARCHAR);
                    }

                    ps.setInt(10, book.totalQuantity());
                    ps.setInt(11, book.availableQuantity());

                    ps.addBatch();
                    existingCodes.add(book.documentCode());
                    inserted++;
                    pendingBatch++;

                    if (pendingBatch >= JDBC_BATCH_SIZE) {
                        ps.executeBatch();
                        pendingBatch = 0;
                    }
                }

                if (pendingBatch > 0) {
                    ps.executeBatch();
                }
                conn.commit();
            } catch (SQLException ex) {
                conn.rollback();
                throw ex;
            }

            int totalInDb = countBooks(conn);
            System.out.printf("Database import complete: inserted=%d, skipped=%d, total_in_db=%d%n",
                    inserted, skipped, totalInDb);
        }
    }

    private static Set<String> loadExistingDocumentCodes(Connection conn) throws SQLException {
        Set<String> codes = new HashSet<>();
        try (Statement st = conn.createStatement();
             ResultSet rs = st.executeQuery("SELECT document_code FROM dbo.books WHERE document_code IS NOT NULL")) {
            while (rs.next()) {
                String code = rs.getString(1);
                if (code != null) {
                    codes.add(code.trim());
                }
            }
        }
        return codes;
    }

    private static int countBooks(Connection conn) throws SQLException {
        try (Statement st = conn.createStatement();
             ResultSet rs = st.executeQuery("SELECT COUNT(*) FROM dbo.books")) {
            return rs.next() ? rs.getInt(1) : 0;
        }
    }

    private static String envOrDefault(String name, String fallback) {
        String val = System.getenv(name);
        return (val == null || val.isBlank()) ? fallback : val.trim();
    }
}
