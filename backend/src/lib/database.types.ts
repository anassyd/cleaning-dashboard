
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "app_settings": {
                  Row: {
                    "key": string,"updated_at": string,"value": NonNullable<Json>
                  }
                  ComputedFields: never
                  Insert: {
                    "key": string,"updated_at"?: string,"value": NonNullable<Json>
                  }
                  Update: {
                    "key"?: string,"updated_at"?: string,"value"?: NonNullable<Json>
                  }
                  Relationships: [
                    
                  ]
                },"audit_log": {
                  Row: {
                    "action": Database["public"]['Enums']["audit_action"],"actor_id": string,"created_at": string,"hash": string,"id": number,"payload": NonNullable<Json>,"prev_hash": string,"scan_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "action": Database["public"]['Enums']["audit_action"],"actor_id": string,"created_at": string,"hash": string,"id": number,"payload"?: NonNullable<Json>,"prev_hash": string,"scan_id"?: string | null
                  }
                  Update: {
                    "action"?: Database["public"]['Enums']["audit_action"],"actor_id"?: string,"created_at"?: string,"hash"?: string,"id"?: number,"payload"?: NonNullable<Json>,"prev_hash"?: string,"scan_id"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "audit_log_actor_id_fkey"
      columns: ["actor_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "audit_log_scan_id_fkey"
      columns: ["scan_id"]
isOneToOne: false
      referencedRelation: "scans"
      referencedColumns: ["id"]
    }
                  ]
                },"checklist_templates": {
                  Row: {
                    "created_at": string,"created_by": string | null,"items": NonNullable<Json>,"revision": number,"room_id": string | null,"version": number
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"created_by"?: string | null,"items": NonNullable<Json>,"revision": number,"room_id"?: string | null,"version": number
                  }
                  Update: {
                    "created_at"?: string,"created_by"?: string | null,"items"?: NonNullable<Json>,"revision"?: number,"room_id"?: string | null,"version"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "checklist_templates_created_by_fkey"
      columns: ["created_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "checklist_templates_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"cleaning_schedules": {
                  Row: {
                    "assigned_to": string,"created_at": string,"days_of_week": (number)[] | null,"frequency": Database["public"]['Enums']["schedule_frequency"],"id": string,"is_active": boolean,"room_id": string,"updated_at": string,"window_end": string,"window_start": string
                  }
                  ComputedFields: never
                  Insert: {
                    "assigned_to": string,"created_at"?: string,"days_of_week"?: (number)[] | null,"frequency": Database["public"]['Enums']["schedule_frequency"],"id"?: string,"is_active"?: boolean,"room_id": string,"updated_at"?: string,"window_end": string,"window_start": string
                  }
                  Update: {
                    "assigned_to"?: string,"created_at"?: string,"days_of_week"?: (number)[] | null,"frequency"?: Database["public"]['Enums']["schedule_frequency"],"id"?: string,"is_active"?: boolean,"room_id"?: string,"updated_at"?: string,"window_end"?: string,"window_start"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "cleaning_schedules_assigned_to_fkey"
      columns: ["assigned_to"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "cleaning_schedules_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "created_at": string,"id": string,"is_active": boolean,"name": string,"role": Database["public"]['Enums']["app_role"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id": string,"is_active"?: boolean,"name": string,"role"?: Database["public"]['Enums']["app_role"],"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"role"?: Database["public"]['Enums']["app_role"],"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"room_qr_tokens": {
                  Row: {
                    "room_id": string,"token": string,"valid_from": string,"valid_until": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "room_id": string,"token": string,"valid_from": string,"valid_until"?: string | null
                  }
                  Update: {
                    "room_id"?: string,"token"?: string,"valid_from"?: string,"valid_until"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "room_qr_tokens_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    }
                  ]
                },"rooms": {
                  Row: {
                    "created_at": string,"floor": number,"id": string,"is_active": boolean,"name": string,"photo_path": string | null,"priority": string,"qr_token": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"floor": number,"id"?: string,"is_active"?: boolean,"name": string,"photo_path"?: string | null,"priority"?: string,"qr_token"?: string,"updated_at"?: string
                  }
                  Update: {
                    "created_at"?: string,"floor"?: number,"id"?: string,"is_active"?: boolean,"name"?: string,"photo_path"?: string | null,"priority"?: string,"qr_token"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"scans": {
                  Row: {
                    "checklist": Json | null,"checklist_version": number | null,"client_clock_offset_ms": number | null,"clock_suspicious": boolean | null,"id": string,"photo_url": string | null,"room_id": string,"scanned_at": string,"synced_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "checklist"?: Json | null,"checklist_version"?: number | null,"client_clock_offset_ms"?: number | null,"clock_suspicious"?: never,"id": string,"photo_url"?: string | null,"room_id": string,"scanned_at": string,"synced_at"?: string,"user_id": string
                  }
                  Update: {
                    "checklist"?: Json | null,"checklist_version"?: number | null,"client_clock_offset_ms"?: number | null,"clock_suspicious"?: never,"id"?: string,"photo_url"?: string | null,"room_id"?: string,"scanned_at"?: string,"synced_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "scans_checklist_version_fkey"
      columns: ["checklist_version"]
isOneToOne: false
      referencedRelation: "checklist_templates"
      referencedColumns: ["version"]
    },{
      foreignKeyName: "scans_room_id_fkey"
      columns: ["room_id"]
isOneToOne: false
      referencedRelation: "rooms"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "scans_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "app_timezone":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"attach_scan_photo":
{ Args: { "p_path": string,"p_scan_id": string }; Returns: Json
                           },
"audit_hash":
{ Args: { "p_action": Database["public"]['Enums']["audit_action"],"p_actor_id": string,"p_created_at": string,"p_id": number,"p_payload": Json,"p_prev_hash": string,"p_scan_id": string }; Returns: string
                           },
"checklist_is_valid":
{ Args: { "p_checklist": Json,"p_room_id": string,"p_version": number }; Returns: boolean
                           },
"custom_access_token_hook":
{ Args: { "event": Json }; Returns: Json
                           },
"effective_checklist":
{ Args: { "p_room_id": string }; Returns: {
              "is_custom": boolean,"items": Json,"revision": number,"version": number
            }[]
                           },
"generate_qr_token":
{ Args: Record<PropertyKey, never>; Returns: string
                           },
"get_checklist_template":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"get_checklist_templates":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"get_my_rooms":
{ Args: { "p_date"?: string,"p_now"?: string }; Returns: Json
                           },
"get_room_checklist":
{ Args: { "p_room_id": string }; Returns: Json
                           },
"get_scan":
{ Args: { "p_id": string }; Returns: Json
                           },
"get_scans":
{ Args: { "p_ids": (string)[] }; Returns: Json
                           },
"is_admin":
{ Args: Record<PropertyKey, never>; Returns: boolean
                           },
"list_audit":
{ Args: { "p_action"?: Database["public"]['Enums']["audit_action"],"p_from"?: string,"p_page"?: number,"p_page_size"?: number,"p_room"?: string,"p_to"?: string,"p_user"?: string }; Returns: Json
                           },
"list_scans":
{ Args: { "p_from"?: string,"p_page"?: number,"p_page_size"?: number,"p_room"?: string,"p_to"?: string,"p_user"?: string }; Returns: Json
                           },
"list_staff":
{ Args: { "p_include_inactive"?: boolean,"p_search"?: string }; Returns: Json
                           },
"publish_checklist_template":
{ Args: { "p_items": Json }; Returns: number
                           },
"publish_room_checklist":
{ Args: { "p_labels": Json,"p_room_id": string }; Returns: Json
                           },
"record_scan":
{ Args: { "p_checklist"?: Json,"p_checklist_version"?: number,"p_client_clock_offset_ms"?: number,"p_qr_token": string,"p_scan_id": string,"p_scanned_at": string }; Returns: Json
                           },
"record_staff_created":
{ Args: { "p_id": string }; Returns: Json
                           },
"regenerate_room_qr":
{ Args: { "p_room_id": string }; Returns: string
                           },
"replace_schedule":
{ Args: { "p_assigned_to": string,"p_days_of_week": (number)[],"p_frequency": Database["public"]['Enums']["schedule_frequency"],"p_id": string,"p_is_active"?: boolean,"p_window_end": string,"p_window_start": string }; Returns: string
                           },
"report_trends":
{ Args: { "p_days": number,"p_now"?: string }; Returns: Json
                           },
"report_trends_totals":
{ Args: { "p_row": Json }; Returns: Json
                           },
"scan_to_json":
{ Args: { "p_id": string }; Returns: Json
                           },
"schedule_occurrences":
{ Args: { "p_from": string,"p_now"?: string,"p_room"?: string,"p_to": string,"p_user"?: string }; Returns: {
              "assigned_to": string,"done_scan_id": string,"done_scanned_at": string,"late_scan_id": string,"occurrence_date": string,"room_id": string,"schedule_id": string,"status": string,"window_end_ts": string,"window_start_ts": string
            }[]
                           },
"set_room_photo":
{ Args: { "p_path"?: string,"p_room_id": string }; Returns: string
                           },
"staff_item":
{ Args: { "p_id": string }; Returns: Json
                           },
"sync_scans":
{ Args: { "p_items": Json }; Returns: Json
                           },
"update_staff":
{ Args: { "p_id": string,"p_is_active"?: boolean,"p_name"?: string }; Returns: Json
                           },
"verify_audit_chain":
{ Args: Record<PropertyKey, never>; Returns: Json
                           }
          }
          Enums: {
            "app_role": "staff"|"admin","audit_action": "scan_created"|"photo_attached"|"room_created"|"room_updated"|"qr_regenerated"|"schedule_created"|"schedule_updated"|"staff_created"|"staff_updated"|"checklist_published","schedule_frequency": "daily"|"weekly"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            "app_role": ["staff", "admin"],"audit_action": ["scan_created", "photo_attached", "room_created", "room_updated", "qr_regenerated", "schedule_created", "schedule_updated", "staff_created", "staff_updated", "checklist_published"],"schedule_frequency": ["daily", "weekly"]
          }
        }
} as const
