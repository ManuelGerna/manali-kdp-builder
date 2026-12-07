export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

type PublishingTable<Row, Insert> = { Row: Row; Insert: Insert; Update: Partial<Row>; Relationships: [] };
type MetadataRow = { book_id: string; revision: number; document: Json; updated_at: string };
type MetadataVersionRow = { book_id: string; revision: number; document: Json; created_at: string };
type SeriesRow = { id: string; owner_id: string; visibility: string; name: string; subtitle: string; description: string;
  default_author: string; default_brand: string; logo: string | null; defaults: Json; updated_at: string };
type PublicationRow = {
  id: string; book_id: string; revision: number; metadata_revision: number | null; print_edition_id: string | null;
  format: string; marketplace: string; edition_label: string; isbn: string; asin: string; list_price: number | null;
  currency: string; submitted_on: string | null; published_on: string | null; amazon_url: string; status: string;
  checklist: Json; created_at: string; updated_at: string;
  metadata_snapshot: Json | null;
};
type PublishingRunRow = {
  id: string; book_id: string | null; user_id: string; kind: string; status: string; cache_key: string;
  manuscript_key: string | null; market_key: string | null; content_hash: string | null; context: Json;
  manuscript: Json; market: Json; result: Json; calls: Json; error_code: string | null; reserved_micros: number;
  spent_micros: number | null; started_at: string; finished_at: string | null; lease_until: string;
};

export type Database = {
  public: {
    Tables: {
      kdp_series: PublishingTable<SeriesRow, Pick<SeriesRow, "owner_id" | "name"> & Partial<SeriesRow>>;
      kdp_publishing_metadata: PublishingTable<MetadataRow, Pick<MetadataRow, "book_id" | "document"> & Partial<MetadataRow>>;
      kdp_publishing_versions: PublishingTable<MetadataVersionRow, MetadataVersionRow>;
      kdp_publications: PublishingTable<PublicationRow, Pick<PublicationRow, "book_id" | "marketplace" | "currency"> & Partial<PublicationRow>>;
      kdp_ai_runs: PublishingTable<PublishingRunRow, Pick<PublishingRunRow, "user_id" | "kind" | "cache_key" | "reserved_micros"> & Partial<PublishingRunRow>>;
      kdp_books: {
        Row: {
          id: string;
          title: string;
          subtitle: string | null;
          author_name: string;
          series_id: string | null;
          editorial_print: Json;
          language: string;
          book_type: string;
          status: string;
          ai_usage_type: string;
          internal_description: string | null;
          visibility: string;
          created_by: string | null;
          created_by_user_id: string | null;
          created_by_email: string | null;
          updated_by_user_id: string | null;
          updated_by_email: string | null;
          archived_at: string | null;
          archived_by_user_id: string | null;
          archived_by_email: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          title: string;
          subtitle?: string | null;
          author_name: string;
          series_id?: string | null;
          editorial_print?: Json;
          language?: string;
          book_type?: string;
          status?: string;
          ai_usage_type?: string;
          internal_description?: string | null;
          visibility?: string;
          created_by?: string | null;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          updated_by_user_id?: string | null;
          updated_by_email?: string | null;
          archived_at?: string | null;
          archived_by_user_id?: string | null;
          archived_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          title?: string;
          subtitle?: string | null;
          author_name?: string;
          series_id?: string | null;
          editorial_print?: Json;
          language?: string;
          book_type?: string;
          status?: string;
          ai_usage_type?: string;
          internal_description?: string | null;
          visibility?: string;
          created_by?: string | null;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          updated_by_user_id?: string | null;
          updated_by_email?: string | null;
          archived_at?: string | null;
          archived_by_user_id?: string | null;
          archived_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [];
      };
      kdp_book_settings: {
        Row: {
          id: string;
          book_id: string;
          trim_size: string;
          bleed: boolean;
          interior_type: string;
          paper_type: string;
          body_font: string;
          heading_font: string;
          body_font_size: number;
          line_height: number;
          margin_top: number;
          margin_bottom: number;
          margin_inner: number;
          margin_outer: number;
          page_numbering: boolean;
          print_options: Json;
          header_enabled: boolean;
          footer_enabled: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          book_id: string;
          trim_size?: string;
          bleed?: boolean;
          interior_type?: string;
          paper_type?: string;
          body_font?: string;
          heading_font?: string;
          body_font_size?: number;
          line_height?: number;
          margin_top?: number;
          margin_bottom?: number;
          margin_inner?: number;
          margin_outer?: number;
          page_numbering?: boolean;
          print_options?: Json;
          header_enabled?: boolean;
          footer_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          book_id?: string;
          trim_size?: string;
          bleed?: boolean;
          interior_type?: string;
          paper_type?: string;
          body_font?: string;
          heading_font?: string;
          body_font_size?: number;
          line_height?: number;
          margin_top?: number;
          margin_bottom?: number;
          margin_inner?: number;
          margin_outer?: number;
          page_numbering?: boolean;
          print_options?: Json;
          header_enabled?: boolean;
          footer_enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kdp_book_settings_book_id_fkey";
            columns: ["book_id"];
            isOneToOne: true;
            referencedRelation: "kdp_books";
            referencedColumns: ["id"];
          },
        ];
      };
      kdp_sections: {
        Row: {
          id: string;
          book_id: string;
          section_type: string;
          title: string | null;
          subtitle: string | null;
          body: string | null;
          sort_order: number;
          include_in_toc: boolean;
          section_status: string;
          page_break_before: boolean;
          layout_preset: string;
          editor_notes: string | null;
          settings: Json;
          created_by_user_id: string | null;
          created_by_email: string | null;
          updated_by_user_id: string | null;
          updated_by_email: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          book_id: string;
          section_type: string;
          title?: string | null;
          subtitle?: string | null;
          body?: string | null;
          sort_order?: number;
          include_in_toc?: boolean;
          section_status?: string;
          page_break_before?: boolean;
          layout_preset?: string;
          editor_notes?: string | null;
          settings?: Json;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          updated_by_user_id?: string | null;
          updated_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          book_id?: string;
          section_type?: string;
          title?: string | null;
          subtitle?: string | null;
          body?: string | null;
          sort_order?: number;
          include_in_toc?: boolean;
          section_status?: string;
          page_break_before?: boolean;
          layout_preset?: string;
          editor_notes?: string | null;
          settings?: Json;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          updated_by_user_id?: string | null;
          updated_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kdp_sections_book_id_fkey";
            columns: ["book_id"];
            isOneToOne: false;
            referencedRelation: "kdp_books";
            referencedColumns: ["id"];
          },
        ];
      };
      kdp_assets: {
        Row: {
          id: string;
          book_id: string;
          asset_type: string;
          title: string | null;
          file_path: string | null;
          alt_text: string | null;
          prompt: string | null;
          status: string;
          created_by_user_id: string | null;
          created_by_email: string | null;
          updated_by_user_id: string | null;
          updated_by_email: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          book_id: string;
          asset_type?: string;
          title?: string | null;
          file_path?: string | null;
          alt_text?: string | null;
          prompt?: string | null;
          status?: string;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          updated_by_user_id?: string | null;
          updated_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          book_id?: string;
          asset_type?: string;
          title?: string | null;
          file_path?: string | null;
          alt_text?: string | null;
          prompt?: string | null;
          status?: string;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          updated_by_user_id?: string | null;
          updated_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kdp_assets_book_id_fkey";
            columns: ["book_id"];
            isOneToOne: false;
            referencedRelation: "kdp_books";
            referencedColumns: ["id"];
          },
        ];
      };
      kdp_section_blocks: {
        Row: {
          id: string;
          book_id: string;
          section_id: string;
          asset_id: string | null;
          block_type: string;
          title: string | null;
          body: string | null;
          sort_order: number;
          layout_preset: string;
          print_visibility: string;
          editor_notes: string | null;
          created_by_user_id: string | null;
          created_by_email: string | null;
          updated_by_user_id: string | null;
          updated_by_email: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          book_id: string;
          section_id: string;
          asset_id?: string | null;
          block_type?: string;
          title?: string | null;
          body?: string | null;
          sort_order?: number;
          layout_preset?: string;
          print_visibility?: string;
          editor_notes?: string | null;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          updated_by_user_id?: string | null;
          updated_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          book_id?: string;
          section_id?: string;
          asset_id?: string | null;
          block_type?: string;
          title?: string | null;
          body?: string | null;
          sort_order?: number;
          layout_preset?: string;
          print_visibility?: string;
          editor_notes?: string | null;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          updated_by_user_id?: string | null;
          updated_by_email?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kdp_section_blocks_asset_id_fkey";
            columns: ["asset_id"];
            isOneToOne: false;
            referencedRelation: "kdp_assets";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kdp_section_blocks_book_id_fkey";
            columns: ["book_id"];
            isOneToOne: false;
            referencedRelation: "kdp_books";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kdp_section_blocks_section_id_fkey";
            columns: ["section_id"];
            isOneToOne: false;
            referencedRelation: "kdp_sections";
            referencedColumns: ["id"];
          },
        ];
      };
      kdp_exports: {
        Row: {
          print_created_by: string | null;
          id: string;
          book_id: string;
          export_type: string;
          file_path: string | null;
          file_name: string | null;
          page_count: number | null;
          validation_status: string;
          validation_report: Json;
          created_at: string;
        };
        Insert: {
          print_created_by?: string | null;
          id?: string;
          book_id: string;
          export_type: string;
          file_path?: string | null;
          file_name?: string | null;
          page_count?: number | null;
          validation_status?: string;
          validation_report?: Json;
          created_at?: string;
        };
        Update: {
          print_created_by?: string | null;
          id?: string;
          book_id?: string;
          export_type?: string;
          file_path?: string | null;
          file_name?: string | null;
          page_count?: number | null;
          validation_status?: string;
          validation_report?: Json;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kdp_exports_book_id_fkey";
            columns: ["book_id"];
            isOneToOne: false;
            referencedRelation: "kdp_books";
            referencedColumns: ["id"];
          },
        ];
      };
      kdp_imported_pages: {
        Row: {
          id: string;
          book_id: string;
          import_run_id: string | null;
          section_id: string | null;
          page_number: number;
          template_id: string | null;
          title: string | null;
          source_type: string | null;
          source_ref: string | null;
          status: string;
          content: Json;
          warnings: Json;
          errors: Json;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          book_id: string;
          import_run_id?: string | null;
          section_id?: string | null;
          page_number: number;
          template_id?: string | null;
          title?: string | null;
          source_type?: string | null;
          source_ref?: string | null;
          status?: string;
          content?: Json;
          warnings?: Json;
          errors?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Update: {
          id?: string;
          book_id?: string;
          import_run_id?: string | null;
          section_id?: string | null;
          page_number?: number;
          template_id?: string | null;
          title?: string | null;
          source_type?: string | null;
          source_ref?: string | null;
          status?: string;
          content?: Json;
          warnings?: Json;
          errors?: Json;
          created_at?: string;
          updated_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kdp_imported_pages_book_id_fkey";
            columns: ["book_id"];
            isOneToOne: false;
            referencedRelation: "kdp_books";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kdp_imported_pages_import_run_id_fkey";
            columns: ["import_run_id"];
            isOneToOne: false;
            referencedRelation: "kdp_import_runs";
            referencedColumns: ["id"];
          },
          {
            foreignKeyName: "kdp_imported_pages_section_id_fkey";
            columns: ["section_id"];
            isOneToOne: false;
            referencedRelation: "kdp_sections";
            referencedColumns: ["id"];
          },
        ];
      };
      kdp_import_runs: {
        Row: {
          id: string;
          book_id: string;
          import_token: string;
          draft_hash: string;
          report: Json;
          import_kind: string;
          parser_version: string | null;
          source_draft_version: string | null;
          normalized_project: Json | null;
          cover_brief: Json | null;
          kdp_metadata: Json | null;
          quality_checklist: Json | null;
          created_by_user_id: string | null;
          created_by_email: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          book_id: string;
          import_token: string;
          draft_hash: string;
          report?: Json;
          import_kind?: string;
          parser_version?: string | null;
          source_draft_version?: string | null;
          normalized_project?: Json | null;
          cover_brief?: Json | null;
          kdp_metadata?: Json | null;
          quality_checklist?: Json | null;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          book_id?: string;
          import_token?: string;
          draft_hash?: string;
          report?: Json;
          import_kind?: string;
          parser_version?: string | null;
          source_draft_version?: string | null;
          normalized_project?: Json | null;
          cover_brief?: Json | null;
          kdp_metadata?: Json | null;
          quality_checklist?: Json | null;
          created_by_user_id?: string | null;
          created_by_email?: string | null;
          created_at?: string;
        };
        Relationships: [
          {
            foreignKeyName: "kdp_import_runs_book_id_fkey";
            columns: ["book_id"];
            isOneToOne: false;
            referencedRelation: "kdp_books";
            referencedColumns: ["id"];
          },
        ];
      };
    };
    Views: Record<string, never>;
    Functions: {
      kdp_ai_reserve: { Args: { p_actor: string; p_book: string | null; p_kind: string; p_key: string; p_reserved: number; p_budget: number; p_context: Json }; Returns: string };
      kdp_ai_month: { Args: Record<PropertyKey, never>; Returns: Json };
      kdp_print_snapshot: { Args: { p_book_id: string }; Returns: Json };
      kdp_create_series_book: { Args: { p_series_id: string; p_title: string; p_author: string; p_visibility: string; p_volume: string }; Returns: string };
      kdp_save_editorial_details: { Args: { p_book_id: string; p_expected_updated_at: string; p_expected_metadata_revision: number;
        p_title: string; p_subtitle: string; p_author: string; p_language: string; p_series_id: string | null; p_fields: Json; p_print: Json; p_visibility: string }; Returns: Json };
      collect_editorial_image_uploads_v1: {
        Args: { p_book_id: string };
        Returns: number;
      };
      kdp_update_book_identity: {
        Args: { p_book_id: string; p_expected_updated_at: string; p_expected_metadata_revision: number; p_title: string; p_subtitle: string; p_author: string };
        Returns: Json;
      };
      kdp_save_publishing_metadata: {
        Args: { p_book_id: string; p_expected_book_updated_at: string; p_expected_revision: number; p_document: Json };
        Returns: number;
      };
      bootstrap_editorial_builder_v1: {
        Args: { p_book_id: string };
        Returns: Json;
      };
      apply_editorial_section_change_v1: {
        Args: { p_book_id: string; p_section_id: string; p_expected_revision: number; p_expected_order: string[]; p_change: Json };
        Returns: Json;
      };
      create_editorial_section_v1: {
        Args: { p_book_id: string; p_title: string; p_section_type: string };
        Returns: string;
      };
      import_kdp_structured_draft_v2: {
        Args: {
          p_book_id: string;
          p_import_token: string;
          p_draft_hash: string;
          p_actor_email: string;
          p_sections: Json;
        };
        Returns: Json;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export type Tables<
  PublicTableName extends keyof Database["public"]["Tables"],
> = Database["public"]["Tables"][PublicTableName]["Row"];

export type TablesInsert<
  PublicTableName extends keyof Database["public"]["Tables"],
> = Database["public"]["Tables"][PublicTableName]["Insert"];

export type TablesUpdate<
  PublicTableName extends keyof Database["public"]["Tables"],
> = Database["public"]["Tables"][PublicTableName]["Update"];
